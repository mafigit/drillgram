import type { C4Level } from '../index'
import { COLUMN_KEYS, DiagramFormatError, sourcesProblem, ELEMENT_ID, ELEMENT_KINDS, canHaveShape, columnsProblem, isBoxShape, isGroupStyle, isLineColour, isLineStyle, isFillColour, tidyInstances, validateDiagram, withPortsFreed } from './model'
import type { BoxShape, SourceLink, ColumnKey, Diagram, DiagramElement, DiagramLayout, DiagramFrame, ElementKind, GroupStyle, LineColour, LineStyle, FillColour, ReferredInteraction, Relationship, TableColumn } from './model'
import { ByPlace } from './byPlace'
import { allClear, cardSides, clearAcross, sidesOf } from './clearance'
import type { KeptClear, Sides } from './clearance'
import { objectById, objectsInOrder, objectsOn } from './objectById'
import { svgDrawingProblem } from './svgDrawing'
import { UML_METACLASSES, copyUml, isViewNotation, notationInside, opensOntoInteraction, sameUml, tidyUmlConnection, tidyUmlElement, umlConnectionProblem, umlElementProblem, umlShape } from '../uml/model'
import { interactionViewOf } from '../uml/interactionOverviewEvents'
import { inlineMessageLines, interactionName, isInteractionNode } from '../uml/interactionOverview'
import type { UmlConnection, UmlElement, UmlMetaclass, ViewNotation } from '../uml/model'
import { combinedFragments, interactionByIds } from '../uml/interaction'
import { communicationLines, isCommunicationView } from '../uml/communication'
import { communicationOutline } from '../uml/communicationText'
import { interactionNotation } from '../uml/interactionViews'
import type { InteractionNotation } from '../uml/interactionViews'
import type { Message } from '../uml/interaction'
import { interactionsApart, validateInteractionView, validateInteractions } from '../uml/interactions'
import type { Interaction } from '../uml/interaction'
import { isPseudostateKind, transitionLabel, vertexSize } from '../uml/state'
import type { PseudostateKind } from '../uml/state'
import { controlNodeSize } from '../uml/activity'
import { isArtifact } from '../uml/deployment'
import { profilesShown } from '../uml/profile'
import { PORT_SIZE, SYSML_PORTS_TOP, isPort, nextPinPlace, nextPortPlace, outsideNameBox, pinSide, portNameOutside, portPlace, portSide, portSize, portsAround } from '../uml/component'
import { sysmlTitle } from '../sysml/features'
import { sysmlDiagramOfView } from '../sysml/view'
import { isInterconnectionLine } from '../sysml/interconnection'
import { sysmlViewProblem, withSysmlViews } from '../sysml/views'
import type { SysmlView } from '../sysml/views'
import { sysmlDrawingOf } from '../sysml/tree'
import { SYSML_METACLASSES, keptSysmlSource, sameSysml, sysmlConnectionProblem, sysmlElementProblem, sysmlShape, sysmlSourceProblem, tidySysmlConnection, tidySysmlElement } from '../sysml/model'
import type { SysmlConnection, SysmlElement, SysmlMetaclass, SysmlSource } from '../sysml/model'
import { isSysmlBehaviourLine, sysmlLineLabel, sysmlNodeSize, sysmlNotationInside } from '../sysml/behaviour'
import { nestedCards, nestedWith, oneInOther } from '../sysml/nesting'
import { ownOf, put } from '../own'
import type { BorderSide } from '../uml/component'
import { validateTags } from './tags'
import type { TagGroup } from './tags'
import { validateDecisions } from './decisions'
import type { Decision } from './decisions'
import { isIconName, mayCarryIcon, validateIconSets } from './customIcons'
import type { CustomIconSet } from './customIcons'

export interface Point {
  x: number
  y: number
}

/** An object of the architecture. It exists once in the model and can be placed on many views. */
export interface ModelObject extends Omit<DiagramElement, 'attachedTo'> {
  /** Id of the object this one lives inside, for example a container's software system. */
  parent?: string
  /**
   * Icons attached to the object, shown on a corner of its card on every diagram: what it is made
   * with or runs on. Each is the name of an icon in the editor's icon library, or of a custom icon
   * (`<prefix>:<name>`, #104) the workspace holds or held.
   */
  icons?: string[]
  /**
   * Ids of its tags (J12), at most one of each group (tags.ts), in the order they were given.
   * Absent when it has none.
   */
  tags?: string[]
  /**
   * Where it came from, when it was gathered from other workspaces (J99, gather.ts): its name,
   * description and external are theirs, and change only there. Absent on a box of this workspace.
   */
  sources?: SourceLink[]
}

/** How many icons one object can carry: one (owner's call, 2026-11-25; it was six before). */
export const MAX_ICONS = 1

export interface Connection extends Relationship {
  id: string
  /** Where it came from, when it was gathered from other workspaces (J99): its label and technology are theirs. */
  sources?: SourceLink[]
}

export interface Model {
  objects: ModelObject[]
  connections: Connection[]
}

/** A diagram: a selection of model objects and connections, and where they sit on the canvas. */
/**
 * A frame on one view around some of its cards: a deployment node, a zone, a team. It belongs to
 * the view, not to the model: the same cards can stand in other frames on another view.
 */
export interface ViewGroup {
  id: string
  name: string
  /** What the frame is, in a few words: "Deployment Node: Azure App Service". */
  type?: string
  /** How it is drawn, when as a cloud draws such a frame (a VPC, a subnet); dashed and plain without. */
  style?: GroupStyle
  /** The frame of the same view it stands in, when it stands in one (a subnet in a VPC, J79). */
  parent?: string
  /** The colour of its line, name and fill (J86), over its style's; grey, or its style's, without. */
  colour?: LineColour
  /** How strongly its colour fills it, 0 to 100 (J86); the frame's usual tint without. */
  opacity?: number
  /**
   * Ids of the objects whose cards it holds itself, each placed on the view: one at least,
   * unless a frame stands in it.
   */
  members: string[]
}

export interface View {
  id: string
  /**
   * The name of a view that was added: a box, and the Overview, can have several views, each with
   * its own cards and layout. Absent on the first view, the one every box has.
   */
  name?: string
  /**
   * Id of the object the view looks inside: its parts stand in its frame there. Absent on the
   * Overview, the diagram every workspace starts with.
   */
  scope?: string
  /** Top-left corner of each object placed on this view, by object id, in canvas pixels. */
  positions: Record<string, Point>
  /** Ids of the connections shown on this view. Both ends are placed on it. */
  connections: string[]
  /**
   * Size of each card on this view whose size is not `CARD`, by object id. Absent when every card
   * is `CARD`. The layout engine makes a card with many connections larger (see `arrangeView`).
   */
  sizes?: Record<string, Size>
  /** The frames around cards of this view. A card stands in one of them at most. Absent when there are none. */
  groups?: ViewGroup[]
  /**
   * On the first view inside a deployment node: the containers and software systems put there,
   * which are deployed in the node (J83), in the order they were put. Not the cards of its
   * neighbours around the frame. Absent when nothing is deployed there.
   */
  deployed?: string[]
  /**
   * On the first view inside a box: the cards the view put around its frame by itself, for what
   * its parts are connected to (`withNeighbours`). They go again when nothing brings them any
   * more; a card put there by hand is none of them. Absent when there are none.
   */
  around?: string[]
  /**
   * The cards of this view that are stuck on another card, which they go along with: the stuck
   * card's id to the other's. A sticky note on any card that is no sticky note (J69), a UML port
   * on the border of its own box (J109, `sticksOn`). Both stand on the view. Absent when nothing
   * is stuck on anything.
   */
  attached?: Record<string, string>
  /**
   * A flow (J13), C4's dynamic diagram: a view that was added and tells, in numbered steps, how
   * its cards work together for one feature or use case. It shows its steps instead of the
   * connections of the model (`connections` stays empty). Absent on any other view.
   */
  flow?: Flow
  /**
   * The notation the view is drawn in, as a hint (a UML class diagram): it picks the shape library
   * "Add shape" opens on, the rules hints are given by and the dialect the export writes. It never
   * limits what the view holds. Absent: boxes, as ever.
   */
  notation?: ViewNotation
  /**
   * The objects the view leaves off (J94, as the C4 book asks a diagram to say what it leaves out;
   * its note says "Left off this view"): cards the diagram would bring by itself (around the frame
   * of a box, or a box of the Overview), which it no longer brings, or parts on an added view, in the order they were left off. None of them is placed
   * on the view. Absent when nothing is left off.
   */
  leftOff?: string[]
  /**
   * A System Context view (J95), C4's diagram of one software system: an added view of the
   * Overview focused on this box, which it fills by itself (`syncView`) with the box and what it
   * and its parts are connected to, each as the box that stands on the Overview for it. One per
   * box. Absent on any other view.
   */
  context?: string
  /**
   * On the view inside a box that stands in another box: whether that box is drawn as a boundary
   * around the frame and the cards of its other parts (J96, C4's software system boundary around
   * a container). Absent: as its kind says (`enclosingOf`): drawn around C4's shapes.
   */
  enclosing?: boolean
  /**
   * A view of an interaction of the workspace, by its id (`Workspace.interactions`): an added view
   * whose cards are the interaction's lifelines. In the notation `umlCommunication` it is a
   * communication diagram (J112), its messages numbered on lines between the cards
   * (uml/communication.ts); in `umlTiming` a timing diagram (J115), the cards bands along a time
   * axis (uml/timing.ts); else a sequence diagram (J107), the cards side by side with the
   * messages and combined fragments under them (uml/interaction.ts). Shows no connection of the
   * model. Absent on any other view.
   */
  interaction?: string
  /**
   * What the view is in SysML v2 (SysML 8/10): a `view` of an imported text, or one an agent made
   * with what it exposes; the cards on it are the elements it exposes (sysml/views.ts). Absent on
   * any other view.
   */
  sysml?: SysmlView
}

/** What a flow tells: its steps, in their order. */
export interface Flow {
  steps: FlowStep[]
  /**
   * How it is drawn (J97): C4's two styles of a dynamic diagram, which say the same. Absent:
   * collaboration, numbered lines between the cards (J13); `sequence`: the cards side by side
   * with a lifeline each, the steps top to bottom.
   */
  style?: 'sequence'
}

/** The styles a flow is drawn in (J97), collaboration the first. */
export const FLOW_STYLES = ['collaboration', 'sequence'] as const
export type FlowStyle = (typeof FLOW_STYLES)[number]

/** The style a flow is drawn in; a view that is no flow has none. */
export function flowStyle(view: View | undefined): FlowStyle | undefined {
  return view?.flow === undefined ? undefined : (view.flow.style ?? 'collaboration')
}

/**
 * One step of a flow: along a connection of the model, with a text of its own. The connection
 * keeps its label, so what a step says shows on its flow only.
 */
export interface FlowStep {
  /** Unique on its flow: `s1`, `s2`, … */
  id: string
  /** The connection it goes along; both its ends are cards of the flow. */
  connection: string
  /** What happens in this step: "Submits the cart". */
  text: string
  /** How, when the step says so: "JSON/HTTPS". */
  technology?: string
  /** Against the connection's direction: a reply. */
  reverse?: true
}

/** The size of a card, in canvas pixels. */
export interface Size {
  width: number
  height: number
}

/** Everything the editor holds: one model and the views that show parts of it. */
export interface Workspace {
  model: Model
  views: View[]
  /** How the workspace takes the hints of its notations (J87); absent while nothing was switched off or ignored. */
  hints?: HintSettings
  /** What the entries of the key mean, in the workspace's own words (J92); absent while none says. */
  key?: KeySettings
  /** The groups of tags boxes can carry (J12, tags.ts); absent while there are none. */
  tags?: TagGroup[]
  /**
   * The architecture decisions (J101): why the boxes are as they are, each about some of them.
   * Part of the model, changed by events like it. In the order of their numbers; absent when none.
   */
  decisions?: Decision[]
  /**
   * The highest number a decision was ever given (J101): a number is never given again, also
   * after its decision is deleted, as Nygard numbers ADRs. Absent in a workspace without one.
   */
  lastDecision?: number
  /**
   * The interactions (UML 2.5.1, ch. 17) by their ids: what a sequence diagram (J107) and a
   * communication diagram (J112) show, model data as the boxes are (uml/interactions.ts). Absent
   * while there is none.
   */
  interactions?: Record<string, Interaction>
  /**
   * The SysML v2 texts imported (SysML 2/10), each as it was read, byte for byte, with what stands
   * at its top and is no box: what the export (SysML 3/10) writes back. The boxes made of one name
   * it (`SysmlElement.origin`). Absent while none was imported.
   */
  sysmlSources?: SysmlSource[]
  /**
   * The custom icons the workspace holds (#104), by set, in the order they came: only those put
   * into it one by one, never a whole set of a library. Absent while it holds none.
   */
  iconSets?: CustomIconSet[]
}

/**
 * What the entries of the key mean (J92), for every view: an entry's ID, as the key names it
 * (`fill:blue`, `line:dashed`, `icon:postgresql`), to its meaning ("Changes in this release").
 * The key's entries are the app's (apps/web/src/export/key.ts); the model keeps only the words.
 */
export interface KeySettings {
  meanings: Record<string, string>
}

/** The longest meaning of an entry of the key (J92). */
export const MAX_KEY_MEANING = 300

/**
 * The workspace's settings of hints (hints.ts, J87): the rule sets switched off, and the hints
 * ignored where they are. Each list is absent when empty.
 */
export interface HintSettings {
  /** Ids of the rule sets switched off ("c4"). */
  off?: string[]
  /** Hints ignored, each as `hintKey` names it. */
  ignored?: string[]
}

/** The size of every card, unless its view gives it another one (`cardSize`). In canvas pixels. */
export const CARD: Size = { width: 220, height: 120 }

/** The least space between two cards. Cards never overlap and never come closer than this. */
export const CARD_GAP = 20

/** The size of a new sticky note: square, as a note of paper is. */
export const STICKY_NOTE: Size = { width: 160, height: 160 }

/** Whether an object is a sticky note, which can be stuck on another card (`attachNote`). */
export function isStickyNote(object: { shape?: BoxShape } | undefined): boolean {
  return object?.shape === 'stickyNote'
}

/** The ids of the sticky notes of a workspace: they make no frame larger (`frameBoxes`). */
export function stickyNotes(ws: Workspace): Set<string> {
  return new Set(ws.model.objects.filter(isStickyNote).map((object) => object.id))
}

/**
 * The size a card has by what its box is, on any view: a sticky note's (J69), the sign alone of a
 * UML pseudostate or final state (J105, state.ts) or of a control node of an activity (J106,
 * activity.ts) or a port (J109, component.ts); `undefined` for a card sized by its text.
 */
export function ownSize(object: { shape?: BoxShape; uml?: UmlElement; sysml?: SysmlElement } | undefined): Size | undefined {
  return isStickyNote(object) ? STICKY_NOTE : (vertexSize(object?.uml) ?? controlNodeSize(object?.uml) ?? sysmlNodeSize(object?.sysml) ?? portSize(object?.uml, object?.sysml))
}

/**
 * Whether a card may be stuck on another (`View.attached`): a sticky note on any card that is no
 * sticky note (J69), a UML port on the box it is a port of (J109).
 */
export function sticksOn(card: ModelObject | undefined, on: ModelObject | undefined): boolean {
  if (!card || !on || card === on) return false
  if (isStickyNote(card)) return !isStickyNote(on)
  return isPort(card) && card.parent === on.id
}

// The ports of a box on the views (J109). A port is a point of its box's border: it is on every
// view its box is on, as a card stuck on the box's border, and on the view inside its box on the
// border of the frame (UML's composite structure draws a component's ports there), where it is
// stuck on no card. Where its box is not, it is not either. `withPorts` keeps a view so; the event
// chain runs it on every view after every change (`keptPorts`), and opening a view (`syncView`).

/** Whether a card is a port of the box the view is inside: it stands on that view's frame. */
function onFrame(view: View, object: ModelObject | undefined): boolean {
  return view.scope !== undefined && isPort(object) && object!.parent === view.scope
}

/** The ports on the frame of the view inside their box, in the model's order; none on a view of no box. */
export function framePorts(ws: Workspace, viewId: string): string[] {
  const view = findView(ws, viewId)
  if (!view) return []
  return ws.model.objects.filter((object) => onFrame(view, object) && isPlaced(view, object.id)).map((object) => object.id)
}

/**
 * The frame of the box a view is inside, as the model knows it: around the cards that box holds
 * but the ports on the frame, with `FRAME`'s room; while it holds none, where the first card goes.
 * The editor's frame reaches around the lines between them too. `undefined` on a view of no box.
 */
export function frameOfView(ws: Workspace, viewId: string): (Point & Size) | undefined {
  const view = findView(ws, viewId)
  return view?.scope === undefined ? undefined : frameOf(ws, view)
}

/**
 * The names of the ports on a view that stand outside their boxes (`portNameOutside`), by the
 * ports' ids: about where each is drawn (`outsideNameBox`), with the cards where `changed` puts
 * them. What a frame or a container goes round reaches round these too.
 */
export function portNameBoxes(ws: Workspace, view: View, changed: Readonly<Record<string, Point & Partial<Size>>> = {}): Map<string, Point & Size> {
  const names = new Map<string, Point & Size>()
  for (const port of objectsOn(ws, view)) {
    if (port.parent === undefined || !portNameOutside(port) || !isPlaced(view, port.parent)) continue
    names.set(port.id, outsideNameBox(cardBox(view, port.parent, changed), cardBox(view, port.id, changed), sysmlTitle(port.name, port.sysml)))
  }
  return names
}

function frameOf(ws: Workspace, view: View, changed: Readonly<Record<string, Point & Partial<Size>>> = {}): Point & Size {
  // Not the ports on the frame, nor what is stuck on them, however far (a port of a port, SysML):
  // the frame is placed around the cards, those on it around the frame, else it grew with each change.
  const onFrameAfterAll = (id: string, seen = new Set<string>()): boolean => {
    if (onFrame(view, objectById(ws, id))) return true
    const on = stuckTo(view, id)
    if (on === undefined || seen.has(id)) return false
    seen.add(id)
    return onFrameAfterAll(on, seen)
  }
  const ids = Object.keys(view.positions).filter((id) => holds(ws, view, id) && !onFrameAfterAll(id))
  // The names of their ports that stand outside them too (`portNameBoxes`).
  const names = ids.length === 0 ? new Map<string, Point & Size>() : portNameBoxes(ws, view, changed)
  const own = [...ids.map((id) => cardBox(view, id, changed)), ...ids.flatMap((id) => names.get(id) ?? [])]
  const cards = own.length > 0 ? own : [{ x: 40, y: 40, ...CARD }]
  const x = Math.min(...cards.map((card) => card.x)) - FRAME.side
  const y = Math.min(...cards.map((card) => card.y)) - FRAME.top
  const right = Math.max(...cards.map((card) => card.x + card.width)) + FRAME.side
  const bottom = Math.max(...cards.map((card) => card.y + card.height)) + FRAME.bottom
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * Where a port that comes onto a view is wanted on its box there (`box`, a card or the frame):
 * where it is on its box on another view, as a part of the box's width and height. `undefined`
 * when no view shows it stuck on its box.
 */
function portElsewhere(ws: Workspace, portId: string, ownerId: string, box: Point & Size, size: Size): Point | undefined {
  const other = ws.views.find((v) => stuckTo(v, portId) === ownerId && isPlaced(v, portId) && isPlaced(v, ownerId))
  if (!other) return undefined
  const [port, owner] = [{ ...other.positions[portId]!, ...cardSize(other, portId) }, { ...other.positions[ownerId]!, ...cardSize(other, ownerId) }]
  const across = (port.x + port.width / 2 - owner.x) / owner.width
  const down = (port.y + port.height / 2 - owner.y) / owner.height
  return { x: box.x + across * box.width - size.width / 2, y: box.y + down * box.height - size.height / 2 }
}

/** The ports of a workspace by the boxes they are on: made once for all its views. */
export function portsByBox(ws: Workspace): ReadonlyMap<string, readonly ModelObject[]> {
  const byBox = new Map<string, ModelObject[]>()
  for (const object of ws.model.objects) {
    if (!isPort(object) || object.parent === undefined) continue
    const own = byBox.get(object.parent)
    if (own) own.push(object)
    else byBox.set(object.parent, [object])
  }
  return byBox
}

/** The ports a view has to do with, in the model's order: those on it, and those of its cards, of the box it is inside and of these ports. */
function portsAbout(ws: Workspace, view: View, byBox: ReadonlyMap<string, readonly ModelObject[]>): ModelObject[] {
  if (byBox.size === 0) return []
  const about = new Set<string>()
  const add = (port: ModelObject) => {
    if (about.has(port.id)) return
    about.add(port.id)
    byBox.get(port.id)?.forEach(add)
  }
  for (const id of Object.keys(view.positions)) {
    const object = objectById(ws, id)
    if (object && isPort(object) && object.parent !== undefined) add(object)
    byBox.get(id)?.forEach(add)
  }
  if (view.scope !== undefined) byBox.get(view.scope)?.forEach(add)
  return about.size === 0 ? [] : objectsInOrder(ws, about)
}

/**
 * A view with the ports of its boxes where they belong (J109): each port of a box that stands on
 * it as a card stuck on that box's border (`portPlace`), each port of the box the view is inside on
 * its frame. One that is not there yet comes: where `wanted` says (a file's layout), else where it
 * is on its box on another view, else at the next step of the border (`nextPortPlace`); one the
 * view leaves off (J94) stays off. A port whose box is on neither goes, with its connections. No
 * port comes onto a flow or a view of an interaction. The same view when nothing changes.
 */
export function withPorts(ws: Workspace, view: View, wanted: (id: string) => Point | undefined = () => undefined, byBox = portsByBox(ws)): View {
  if (view.flow || view.interaction !== undefined) return view
  const ports = portsAbout(ws, view, byBox)
  if (ports.length === 0) return view
  let shown = view
  const arrive = (port: ModelObject, box: Point & Size, index: number) => {
    const size = ownSize(port) ?? PORT_SIZE
    // A SysML parameter's pin on the side its direction gives it (SysML 6/10), after the pins there.
    const side = pinSide(port)
    const onSide = () => ports.filter((other) => other !== port && other.parent === port.parent && isPlaced(shown, other.id) && portSide(box, { ...shown.positions[other.id]!, ...cardSize(shown, other.id) }) === side).length
    const next = () => (side === 'left' || side === 'right' ? nextPinPlace(box, size, side, onSide()) : nextPortPlace(box, size, index))
    const at = wanted(port.id) ?? portElsewhere(ws, port.id, port.parent!, box, size) ?? next()
    shown = place(shown, port.id, portPlace(box, size, at), size)
  }
  const coming = (port: ModelObject) => !isPlaced(shown, port.id) && !shown.leftOff?.includes(port.id)
  // On the cards of their boxes first: a port of a part counts to the frame around that part.
  const stuck = new Map<string, number>()
  for (const [id, on] of Object.entries(view.attached ?? {})) if (isPort(objectById(ws, id))) stuck.set(on, (stuck.get(on) ?? 0) + 1)
  let attached = shown.attached
  for (const port of ports) {
    const owner = port.parent!
    if (!isPlaced(shown, owner)) continue
    const box = { ...shown.positions[owner]!, ...cardSize(shown, owner) }
    if (coming(port)) {
      arrive(port, box, stuck.get(owner) ?? 0)
      stuck.set(owner, (stuck.get(owner) ?? 0) + 1)
    }
    if (!isPlaced(shown, port.id)) continue
    if (ownOf(attached, port.id) !== owner) attached = { ...attached, [port.id]: owner }
    const at = shown.positions[port.id]!
    const kept = portPlace(box, cardSize(shown, port.id), at)
    if (kept.x !== at.x || kept.y !== at.y) shown = { ...shown, positions: { ...shown.positions, [port.id]: kept } }
  }
  if (attached !== shown.attached) shown = { ...shown, ...(attached && { attached }) }
  // Then on the frame, around the cards now.
  const own = ports.filter((port) => port.parent === view.scope)
  if (own.length > 0) {
    const frame = frameOf(ws, shown)
    let index = own.filter((port) => isPlaced(shown, port.id)).length
    for (const port of own) {
      if (coming(port)) arrive(port, frame, index++)
      if (!isPlaced(shown, port.id)) continue
      const at = shown.positions[port.id]!
      const kept = portPlace(frame, cardSize(shown, port.id), at)
      if (kept.x !== at.x || kept.y !== at.y) shown = { ...shown, positions: { ...shown.positions, [port.id]: kept } }
    }
  }
  // A port whose box is not here: it goes.
  const gone = new Set(ports.filter((port) => isPlaced(shown, port.id) && !isPlaced(shown, port.parent!) && port.parent !== view.scope).map((port) => port.id))
  if (gone.size > 0) {
    const kept = new Set(shown.connections.filter((id) => {
      const c = ws.model.connections.find((connection) => connection.id === id)
      return c !== undefined && !gone.has(c.from) && !gone.has(c.to)
    }))
    const { attached: was, ...rest } = withoutCards(shown, gone, kept)
    const left = Object.entries(was ?? {}).filter(([id]) => !gone.has(id))
    shown = withAttached(rest, Object.fromEntries(left))
  }
  return shown
}

/**
 * The ports of an import a file places nowhere and no other view shows (#44), on their boxes
 * on a view: none are placed on it yet (`free`), so `withPorts` only steps them along the border.
 * Placed so first (`withPorts`), each goes then to the side of its box (a card, or the frame) its
 * connectors go to, the others spread around the border (`portsAround`). What is at a
 * connector's other end is where its card is, a port of these where its box is.
 */
function importedPorts(ws: Workspace, view: View, free: readonly ModelObject[]): View {
  const ports = free.filter((port) => isPlaced(view, port.id))
  if (ports.length === 0) return view
  const moving = new Set(ports.map((port) => port.id))
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const frame = view.scope === undefined ? undefined : frameOf(ws, view)
  const boxOf = (port: ModelObject): (Point & Size) | undefined =>
    port.parent === view.scope ? frame : isPlaced(view, port.parent!) ? { ...view.positions[port.parent!]!, ...cardSize(view, port.parent!) } : undefined
  const middle = (box: Point & Size): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
  const at = (id: string): Point | undefined => {
    const object = objects.get(id)
    if (moving.has(id) && object) {
      const box = boxOf(object)
      return box && middle(box)
    }
    return isPlaced(view, id) && id !== view.scope ? middle({ ...view.positions[id]!, ...cardSize(view, id) }) : undefined
  }
  let shown = view
  const byBox = new Map<string, ModelObject[]>()
  for (const port of ports) byBox.set(port.parent!, [...(byBox.get(port.parent!) ?? []), port])
  for (const [owner, own] of byBox) {
    const box = boxOf(own[0]!)
    if (!box) continue
    // The box's other ports, by side: those that stand there already.
    const taken: Partial<Record<BorderSide, number>> = {}
    for (const other of ws.model.objects) {
      if (!isPort(other) || other.parent !== owner || moving.has(other.id) || !isPlaced(view, other.id)) continue
      const side = portSide(box, { ...view.positions[other.id]!, ...cardSize(view, other.id) })
      taken[side] = (taken[side] ?? 0) + 1
    }
    // On a SysML card a port wired to nothing stands on its left or its right, below its name: its
    // name outside (`portNameOutside`), clear of the card's name, rows and open button.
    const sysmlCard = owner !== view.scope && objects.get(owner)?.sysml !== undefined
    const wanted = own.map((port) => {
      const ends = ws.model.connections.flatMap((c) => (c.from === port.id ? [c.to] : c.to === port.id ? [c.from] : [])).flatMap((id) => at(id) ?? [])
      const toward = ends.length === 0 ? undefined : { x: ends.reduce((sum, p) => sum + p.x, 0) / ends.length, y: ends.reduce((sum, p) => sum + p.y, 0) / ends.length }
      const side = pinSide(port)
      const sides = sysmlCard && portNameOutside(port) ? (['right', 'left'] as const) : undefined
      return { id: port.id, size: cardSize(view, port.id), ...(toward && { toward }), ...(side && { side }), ...(sides && { sides }) }
    })
    for (const [id, place] of portsAround(box, wanted, taken, sysmlCard ? SYSML_PORTS_TOP : 0)) shown = { ...shown, positions: { ...shown.positions, [id]: place } }
  }
  return shown
}

/** The Overview: the view every workspace starts with. (Its id is from when it was C4's landscape.) */
export const ROOT_VIEW_ID = 'landscape'

// Boxes, and nothing but boxes: an object is a box of some kind (a plain one, or one of C4's
// elements, which are shapes like the others), it may stand inside another box, and any box can
// be opened to look inside. No kind says what may live in what.

/** Every kind of shape an object can have. */
const KINDS: readonly ElementKind[] = ELEMENT_KINDS
/**
 * The kinds that say how they are made: C4's containers, components, infrastructure nodes and
 * deployment nodes, and code (its language and what it is).
 */
const hasTechnology = (kind: ElementKind) =>
  kind === 'container' || kind === 'component' || kind === 'code' || kind === 'infrastructureNode' || kind === 'deploymentNode'
/** The kinds that can be marked as not ours (C4: people and software systems). */
const canBeExternal = (kind: ElementKind) => kind === 'person' || kind === 'softwareSystem'

/** Which details a box of a kind takes beside its name and description, as the editor's form shows them. */
export interface KindDetails {
  /** How it is made: "Spring Boot", "PostgreSQL". */
  technology: boolean
  /** Code says its technology as a language and what it is there ("Go struct"), picked. */
  language: boolean
  /** How many instances it runs ("x1..10"): a deployment node. */
  instances: boolean
  /** It can be marked as not ours. */
  external: boolean
  /** It can take an outline that says what it is (a cylinder, a table). */
  shape: boolean
}

/** Which details a box of `kind` takes (#105): the web's form shows these, and a native editor. */
export function kindDetails(kind: ElementKind): KindDetails {
  return {
    technology: hasTechnology(kind) && kind !== 'code',
    language: kind === 'code',
    instances: kind === 'deploymentNode',
    external: canBeExternal(kind),
    shape: canHaveShape(kind),
  }
}

/**
 * Whether an object is C4's infrastructure node (DNS, a load balancer, a firewall): it belongs on
 * deployment diagrams and stands only on the views it was added to or placed on (J82). Nothing
 * puts it on a diagram by itself (`syncView`), nor a box because of it, and its connections are
 * drawn only where it stands (`reachesCard`).
 */
export function isInfrastructureNode(object: { kind: ElementKind } | undefined): boolean {
  return object?.kind === 'infrastructureNode'
}

/**
 * Whether an object is C4's deployment node (a server, a virtual machine, a Docker container, an
 * execution environment): a box of deployment diagrams that opens like any other (J83). Inside it
 * stand its own nodes and the containers deployed in it (`deployedIn`). Nothing puts it on a
 * diagram by itself (`syncView`), nor around a structure diagram's frame; its own diagram has its
 * neighbours like any box's, each as where it runs (`chainsFor`).
 */
export function isDeploymentNode(object: { kind: ElementKind } | undefined): boolean {
  return object?.kind === 'deploymentNode'
}

/**
 * What is deployed in a deployment node: c4model.com's container instances and software system
 * instances, and a UML artifact (J110), deployed in a UML node as a container is.
 */
const isDeployable = (object: ModelObject | undefined) => object?.kind === 'container' || object?.kind === 'softwareSystem' || isArtifact(object?.uml?.metaclass)

/**
 * Whether an object is deployed in a deployment node: a container or software system of the
 * model placed on the first view inside the node, though it is no part of the node. The container
 * itself, not a copy: it stays a part of its system (J83).
 */
export function deployedIn(ws: Workspace, nodeId: string, objectId: string): boolean {
  const node = objectById(ws, nodeId)
  if (!isDeploymentNode(node)) return false
  const inside = findViewInside(ws, nodeId)
  if (!inside || !isPlaced(inside, objectId) || !inside.deployed?.includes(objectId)) return false
  const object = objectById(ws, objectId)
  return isDeployable(object) && !ancestors(ws, objectId).some((above) => above.id === nodeId)
}

/** Whether placing an object on a view deploys it: a container or software system put on the first view inside a deployment node (J83). */
function deploys(ws: Workspace, view: View, objectId: string): boolean {
  const node = objectById(ws, view.scope)
  return (
    isDeploymentNode(node) &&
    view.name === undefined &&
    isDeployable(objectById(ws, objectId)) &&
    !ancestors(ws, objectId).some((above) => above.id === view.scope)
  )
}

/**
 * Where everything of a workspace is deployed (J83, J91), worked out once per workspace: a
 * workspace is never changed, so it is kept beside it until it is gone.
 */
interface Deployments {
  /** The deployment nodes each object is deployed in, in the model's order of the nodes: its instances. */
  nodesOf: ReadonlyMap<string, readonly string[]>
  /** The environment a deployment node belongs to (`environmentOf`). */
  environment: (nodeId: string) => string
}
const deploymentsCache = new WeakMap<Workspace, Deployments>()

function deployments(ws: Workspace): Deployments {
  const cached = deploymentsCache.get(ws)
  if (cached) return cached
  const nodesOf = new Map<string, string[]>()
  for (const node of ws.model.objects) {
    if (!isDeploymentNode(node)) continue
    for (const id of findViewInside(ws, node.id)?.deployed ?? []) {
      if (!deployedIn(ws, node.id, id)) continue
      nodesOf.set(id, [...(nodesOf.get(id) ?? []), node.id])
    }
  }
  const environments = new Map<string, string>()
  const environment = (nodeId: string) => {
    let found = environments.get(nodeId)
    if (found === undefined) {
      found = environmentOf(ws, nodeId)
      environments.set(nodeId, found)
    }
    return found
  }
  const made = { nodesOf, environment }
  deploymentsCache.set(ws, made)
  return made
}

/**
 * The deployment environment of a deployment node (C4: one deployment diagram per environment,
 * J91): the view its outermost node stands on, as its environment's diagram ("Development", "Live").
 * That is the first added view, in the order of the views (no flow, not inside a deployment node),
 * that shows the outermost node, else the first such view at all; a node on none is an environment
 * of its own. So "Developer Laptop" on the Overview's view "Development" and all inside it are
 * "Development", also when it is put on a later view too. Which view came first is all a workspace
 * knows: when a card was put on a view is not kept.
 */
export function environmentOf(ws: Workspace, nodeId: string): string {
  let top: ModelObject | undefined
  for (const object of ancestors(ws, nodeId)) {
    if (!isDeploymentNode(object)) break
    top = object
  }
  if (!top) return `node:${nodeId}`
  const drawnOn = ws.views.filter(
    (v) => !v.flow && isPlaced(v, top.id) && !ancestors(ws, v.scope).some((o) => isDeploymentNode(o)),
  )
  const view = drawnOn.find((v) => v.name !== undefined) ?? drawnOn[0]
  return view ? `view:${view.id}` : `node:${top.id}`
}

/** The environment of a deployment node or of what stands in one; `undefined` for anything else. */
function environmentOfObject(ws: Workspace, objectId: string | undefined): string | undefined {
  const node = ancestors(ws, objectId).find((o) => isDeploymentNode(o))
  return node ? deployments(ws).environment(node.id) : undefined
}

/**
 * The deployment nodes an object is deployed in (J83): every node whose first view it was put on,
 * each an instance of it (J91), in the model's order of the nodes. Empty for what is deployed
 * nowhere.
 */
export function deploymentsOf(ws: Workspace, objectId: string): string[] {
  return [...(deployments(ws).nodesOf.get(objectId) ?? [])]
}

/**
 * The instances an object runs as: the nodes the nearest of it and the boxes it stands in that is
 * deployed anywhere is deployed in. For a part of a deployed container, its container's. Empty for
 * what is deployed nowhere, with the object that is deployed.
 */
function instancesOf(ws: Workspace, objectId: string): { object: ModelObject; nodes: readonly string[] } | undefined {
  const { nodesOf } = deployments(ws)
  for (const object of ancestors(ws, objectId)) {
    const nodes = nodesOf.get(object.id)
    if (nodes && nodes.length > 0) return { object, nodes }
  }
  return undefined
}

/**
 * The boxes whose card stands for an object on a diagram where it is not itself, nearest first:
 * the object, the boxes it stands in, then each deployment node it runs in and the nodes around
 * that (J83, J91). Where a diagram draws its connections it picks among them by environment
 * (`liftedConnections`).
 */
export function cardsFor(ws: Workspace, objectId: string): ModelObject[] {
  const found = [...ancestors(ws, objectId)]
  for (const node of instancesOf(ws, objectId)?.nodes ?? []) {
    for (const object of ancestors(ws, node)) if (!found.includes(object)) found.push(object)
  }
  return found
}

/** A card a connection's end is drawn at, and the environment it belongs to (none: any). */
interface EndCard {
  card: string
  environment?: string
}

/**
 * The cards a diagram draws a connection's end at (J91): the first of the end and the boxes it
 * stands in that the diagram has a card for (`structural`); else, for each instance of it, the
 * card that holds that instance (`instance`). A diagram of one environment (`within`) takes
 * nothing of another one. Several cards for an instance deployed in several nodes.
 */
function endCards(
  ws: Workspace,
  end: string,
  structural: (object: ModelObject) => EndCard | undefined,
  instance: (node: string, object: ModelObject) => string | undefined,
  within: string | undefined,
): EndCard[] {
  const other = (environment: string | undefined) => within !== undefined && environment !== undefined && environment !== within
  for (const object of ancestors(ws, end)) {
    const found = structural(object)
    if (found) return other(found.environment) ? [] : [found]
  }
  const instances = instancesOf(ws, end)
  if (!instances) return []
  const found: EndCard[] = []
  for (const node of instances.nodes) {
    const environment = deployments(ws).environment(node)
    if (other(environment)) continue
    const card = instance(node, instances.object)
    if (card !== undefined && !found.some((f) => f.card === card && f.environment === environment)) found.push({ card, environment })
  }
  return found
}

/** Whether two ends may be drawn connected: not when they are of two environments. */
const sameEnvironment = (a: EndCard, b: EndCard) => a.environment === undefined || b.environment === undefined || a.environment === b.environment

/**
 * Whether the frame of the box a view is inside holds a card: a part of that box at any depth;
 * inside a deployment node also what is deployed in it (J83). On the Overview and other views of
 * no box, nothing is held.
 */
export function holdsCard(ws: Workspace, viewId: string, objectId: string): boolean {
  const view = findView(ws, viewId)
  return view !== undefined && holds(ws, view, objectId)
}

function holds(ws: Workspace, view: View, objectId: string): boolean {
  if (view.scope === undefined) return false
  return isWithin(ws, view, objectId) || deployedIn(ws, view.scope, objectId)
}

/**
 * Whether a connection's end may be drawn at a card that holds it (the end itself, or a box it
 * stands in): not when on the way up from the end an infrastructure node stands below that card.
 * Such a node is drawn only where it stands itself, and no box stands for it (J82); but the
 * deployment node it stands in does (J83): a switch inside a server is that server one level up.
 */
export function reachesCard(ws: Workspace, end: string, card: string): boolean {
  const chain = ancestors(ws, end)
  for (const [index, object] of chain.entries()) {
    if (object.id === card) return true
    if (isInfrastructureNode(object) && !isDeploymentNode(chain[index + 1])) return false
  }
  return true
}

/**
 * Whether a view may show an object: any object of the model, from any depth, but on the view
 * inside an object never that object itself nor what it is inside (they are around the view,
 * not on it).
 */
function canShow(ws: Workspace, view: View, object: ModelObject): boolean {
  return view.scope === undefined || !ancestors(ws, view.scope).includes(object)
}

/**
 * Whether an imported object goes on the view it is imported on: on the Overview what stands
 * inside no other; on the view inside an object that object's parts and anything from outside
 * it, but nothing deeper inside one of its parts (that is on the part's own diagram).
 */
function landsOn(ws: Workspace, view: View, object: ModelObject): boolean {
  if (view.scope === undefined) return object.parent === undefined
  if (!canShow(ws, view, object)) return false
  return !isWithin(ws, view, object.id) || object.parent === view.scope
}

/**
 * The card that stands for an object outside the box a view is inside: the box that holds the
 * object (or the object itself) and stands directly in the deepest box that holds both it and the
 * view's box; with no such box, the object's outermost box. So a container of another system
 * stands as that system on a Container diagram, and a sibling container as itself on a
 * Component diagram (c4model.com). No kind counts: everything is a box. `undefined` on the
 * Overview, for an object inside the view's box, and for that box and what it stands inside.
 */
function outsideCard(ws: Workspace, view: View, chain: readonly ModelObject[]): string | undefined {
  if (view.scope === undefined) return undefined
  const around = new Set(ancestors(ws, view.scope).map((o) => o.id))
  const shared = chain.findIndex((o) => around.has(o.id))
  if (shared === 0 || chain.some((o) => o.id === view.scope)) return undefined
  return (shared === -1 ? chain.at(-1) : chain[shared - 1])?.id
}

/**
 * An object and the boxes it stands in, nearest first, as the diagram inside a box sees it: its
 * parts' way up on a structure diagram; on the diagram inside a deployment node, for what is
 * deployed, each node it runs in within that node's environment and the nodes around that (J83,
 * J91): one way up per instance, none for what runs only in other environments. What is
 * deployed nowhere has its parts' way up there too.
 */
function chainsFor(ws: Workspace, view: View, objectId: string): ModelObject[][] {
  const own = ancestors(ws, objectId)
  if (!isDeploymentNode(objectById(ws, view.scope))) return [own]
  const instances = instancesOf(ws, objectId)
  if (!instances || !own[0]) return [own]
  const within = environmentOfObject(ws, view.scope)
  return instances.nodes.filter((node) => deployments(ws).environment(node) === within).map((node) => [own[0]!, ...ancestors(ws, node)])
}

/** Whether an object is somewhere inside the object a view is about, at any depth. */
function isWithin(ws: Workspace, view: View, objectId: string): boolean {
  return view.scope !== undefined && ancestors(ws, objectId).slice(1).some((above) => above.id === view.scope)
}

/** What C4 asks an element to say besides its name (c4model.com/diagrams/notation). */
export interface ObjectDetails {
  /** What it does, in a sentence. */
  description?: string
  /** Containers and components only. */
  technology?: string
  /** People and software systems only: outside what the team owns. */
  external?: boolean
  /** Its outline; `''` for the plain rectangle. Not for a person or a piece of code. */
  shape?: BoxShape | ''
  /** The columns of a table, as its form has them: a row without a name is none, `''` is nothing said. */
  columns?: { name: string; type?: string; key?: ColumnKey | '' }[]
  /**
   * The icons it is added with: a shape of a cloud's library starts with its icon (J76). Only
   * when it is added: afterwards `setObjectIcons` gives an object its icons.
   */
  icons?: string[]
  /** Deployment nodes only: how many instances it runs ("1..10", J84); `''` for none. */
  instances?: string
  /** What it is in UML (a class, an interface), tidied as `tidyUmlElement` does; `null` for nothing in UML any more. */
  uml?: UmlElement | null
  /** What it is in SysML v2 (a part def, a port), tidied as `tidySysmlElement` does; `null` for nothing in SysML any more. */
  sysml?: SysmlElement | null
}

/**
 * Icons as `setObjectIcons` takes them: names of icons, each once, `MAX_ICONS` at most; a custom
 * one only when the workspace holds it (#104).
 */
function validIcons(ws: Workspace, icons: unknown): icons is string[] {
  return (
    Array.isArray(icons) &&
    icons.length <= MAX_ICONS &&
    new Set(icons).size === icons.length &&
    icons.every((icon) => mayCarryIcon(ws, icon))
  )
}

/** The columns a form gives, tidied: no spaces around, no column without a name, nothing empty. */
function tidyColumns(columns: ObjectDetails['columns']): TableColumn[] {
  return (columns ?? []).flatMap((column) => {
    const name = typeof column.name === 'string' ? column.name.trim() : ''
    if (name === '') return []
    const type = typeof column.type === 'string' ? column.type.trim() : ''
    const key = (COLUMN_KEYS as readonly unknown[]).includes(column.key) ? (column.key as ColumnKey) : undefined
    return [{ name, ...(type !== '' && { type }), ...(key !== undefined && { key }) }]
  })
}

const sameColumns = (a: TableColumn[] | undefined, b: TableColumn[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

// Editing functions never mutate their input: the editor keeps old workspaces for undo.
// An edit that cannot apply returns its input unchanged.

export function emptyWorkspace(): Workspace {
  return {
    model: { objects: [], connections: [] },
    views: [{ id: ROOT_VIEW_ID, positions: {}, connections: [] }],
  }
}

/**
 * Create an object in the model and place it on a view. Made on the view inside another object,
 * it is a part of that object.
 */
export function addObject(
  ws: Workspace,
  viewId: string,
  kind: ElementKind,
  name: string,
  details: ObjectDetails = {},
  /** Where the card is wanted. Taken when it is free there; otherwise the usual place. */
  at?: Point,
  /** The size of its card on this view, when its text needs more room than `CARD`. */
  size?: Size,
): Workspace {
  const view = findView(ws, viewId)
  const trimmed = name.trim()
  if (!view || trimmed === '' || !KINDS.includes(kind)) return ws
  const parent = view.scope
  const id = uniqueId(trimmed, (id) => objectById(ws, id) !== undefined)
  const description = details.description?.trim()
  const technology = hasTechnology(kind) ? details.technology?.trim() : undefined
  const instances = kind === 'deploymentNode' ? tidyInstances(details.instances) : undefined
  const uml = tidyUmlElement(details.uml)
  const sysml = tidySysmlElement(details.sysml)
  // A pseudostate or a final state (J105), a node or a package (J110) is drawn as UML draws it, a
  // SysML package as a folder (SysML 1/10), unless another outline was asked for.
  const asked = isBoxShape(details.shape) ? details.shape : (umlShape(uml) ?? sysmlShape(sysml))
  const shape = canHaveShape(kind) ? asked : undefined
  const room = isSize(size) ? size : ownSize({ shape, uml, sysml })
  const columns = shape === 'table' ? tidyColumns(details.columns) : []
  // A sticky note is its text alone: no icons.
  const icons = shape !== 'stickyNote' && validIcons(ws, details.icons) ? details.icons : []
  const object: ModelObject = {
    id,
    kind,
    name: trimmed,
    ...(parent !== undefined && { parent }),
    ...(description && { description }),
    ...(technology && { technology }),
    ...(instances !== undefined && { instances }),
    ...(canBeExternal(kind) && details.external === true && { external: true }),
    ...(shape !== undefined && { shape }),
    ...(columns.length > 0 && { columns }),
    ...(uml !== undefined && { uml }),
    ...(sysml !== undefined && { sysml }),
    ...(icons.length > 0 && { icons: [...icons] }),
  }
  // On the view inside an object, its parts fill the grid by themselves: the neighbours that
  // stand around the frame take no place in it.
  const own = () => Object.keys(view.positions).filter((placed) => holds(ws, view, placed)).length
  const usual = parent !== undefined ? firstFree(view, gridSlot, own(), room) : undefined
  const model = { ...ws.model, objects: [...ws.model.objects, object] }
  // A SysML parameter's pin (#103) on the frame by its direction, as an imported one: in on the left, out on the right, wherever it was asked for.
  const pin = parent === undefined ? undefined : pinOnFrame({ ...ws, model }, view, object, room ?? PORT_SIZE)
  const position = pin ?? wantedPlace(view, at, room) ?? usual ?? firstFree(view, gridSlot, Object.keys(view.positions).length, room)
  return {
    model,
    views: replaceView(ws, place(view, id, pin ?? clearOfEnclosing({ ...ws, model }, view, id, position, room), room)),
  }
}

/** Where a new pin of the box a view is inside stands on its frame: after the pins on the side its direction gives it (`pinSide`); none for another box. */
function pinOnFrame(ws: Workspace, view: View, object: ModelObject, size: Size): Point | undefined {
  const side = pinSide(object)
  if (side !== 'left' && side !== 'right') return undefined
  const frame = frameOf(ws, view)
  const onSide = ws.model.objects.filter((other) => other.id !== object.id && other.parent === object.parent && isPort(other) && isPlaced(view, other.id) && portSide(frame, { ...view.positions[other.id]!, ...cardSize(view, other.id) }) === side).length
  return nextPinPlace(frame, size, side, onSide)
}

/**
 * One more object like one that is on the view: its kind, text, icon and card size, named as
 * its copy, standing in the same box. The box alone: not its parts, its connections or the
 * diagram inside it. The copy goes where it is wanted when that is free, else on the next free
 * place to the right of the first.
 */
export function copyObject(ws: Workspace, viewId: string, objectId: string, at?: Point): Workspace {
  const view = findView(ws, viewId)
  const object = objectById(ws, objectId)
  if (!view || !object || !isPlaced(view, objectId)) return ws
  const name = `${object.name} copy`
  const id = uniqueId(name, (id) => objectById(ws, id) !== undefined)
  const { sources: _sources, ...own } = object
  const copy: ModelObject = {
    ...own,
    id,
    name,
    ...(object.icons && { icons: [...object.icons] }),
    ...(object.columns && { columns: object.columns.map((column) => ({ ...column })) }),
    ...(object.uml && { uml: copyUml(object.uml) }),
    ...(object.sysml && { sysml: structuredClone(object.sysml) }),
  }
  const size = cardSize(view, objectId)
  const from = view.positions[objectId]!
  const step = Math.max(320, size.width + 100)
  const position = wantedPlace(view, at, size) ?? firstFree(view, (index) => ({ x: from.x + (index + 1) * step, y: from.y }), 0, size)
  return {
    model: { ...ws.model, objects: [...ws.model.objects, copy] },
    views: replaceView(ws, place(view, id, position, size)),
  }
}

/**
 * The objects of the model that can still be shown on a view; inside a deployment node also a
 * card around its frame that can be deployed there (J83).
 */
export function placeableObjects(ws: Workspace, viewId: string): ModelObject[] {
  const view = findView(ws, viewId)
  if (!view) return []
  const deployable = (o: ModelObject) => isPlaced(view, o.id) && !view.deployed?.includes(o.id) && deploys(ws, view, o.id)
  // A port comes with its box (J109), never by itself.
  return ws.model.objects.filter((o) => (!isPlaced(view, o.id) && canShow(ws, view, o) && !(isPort(o) && o.parent !== undefined)) || deployable(o))
}

/** The boxes an object stands inside, the outermost first; none for an object of the Overview. */
export function boxesAround(ws: Workspace, objectId: string): ModelObject[] {
  return ancestors(ws, objectId).slice(1).reverse()
}

/**
 * Show an object that is already in the model on a view. What is somewhere inside the object
 * the view is about goes among its parts, as a new part does; anything else to the usual place.
 */
export function placeObject(ws: Workspace, viewId: string, objectId: string, at?: Point): Workspace {
  const view = findView(ws, viewId)
  if (!view || !placeableObjects(ws, viewId).some((o) => o.id === objectId)) return ws
  const object = objectById(ws, objectId)
  const size = ownSize(object)
  // What is deployed in a deployment node goes among its parts, and is written down as deployed (J83).
  const deployed = deploys(ws, view, objectId)
  // A card around the frame that is deployed now leaves its place there.
  const { [objectId]: _was, ...others } = view.positions
  const from = isPlaced(view, objectId) ? { ...view, positions: others } : view
  const own = Object.keys(from.positions).filter((placed) => holds(ws, from, placed)).length
  const usual = isWithin(ws, view, objectId) || deployed ? firstFree(from, gridSlot, own, size) : undefined
  const spot = wantedPlace(from, at, size) ?? usual ?? firstFree(from, gridSlot, Object.keys(from.positions).length, size)
  const placed = place(from, objectId, clearOfEnclosing({ ...ws, views: replaceView(ws, from) }, from, objectId, spot, size), size)
  if (!deployed) return { ...ws, views: replaceView(ws, placed) }
  // Put in by hand now: no longer a card the view put around the frame by itself.
  const { around: oldAround, ...rest } = placed
  const around = (oldAround ?? []).filter((id) => id !== objectId)
  return { ...ws, views: replaceView(ws, { ...rest, ...(around.length > 0 && { around }), deployed: [...(view.deployed ?? []), objectId] }) }
}

/**
 * Whether a card with its top-left corner at `position` keeps the gap to every other card on
 * the view. The layout engine finds good places; this only tells a bad one.
 */
export function fitsOnView(
  ws: Workspace,
  viewId: string,
  objectId: string,
  position: Point,
): boolean {
  return findView(ws, viewId) !== undefined && allClear(cardsKeptClear(ws, viewId, objectId), position)
}

/** What `fitsOnView` asks of one card at many places (`groupsKeptClear`). */
export function cardsKeptClear(ws: Workspace, viewId: string, objectId: string): KeptClear[] {
  const view = findView(ws, viewId)
  if (!view || stuckTo(view, objectId) !== undefined) return []
  // A part in its owner's card on an interconnection view (SysML 4/10) is in neither's way.
  const except = new Set([objectId, ...nestedWith(ws, view, objectId)])
  // A note stuck on a card is in nobody's way.
  const others = Object.entries(view.positions).flatMap(([id, at]) => (except.has(id) || stuckTo(view, id) !== undefined ? [] : [sidesOf({ ...at, ...cardSize(view, id) })]))
  return [{ sides: cardSides(cardSize(view, objectId)), others }]
}

/** The size of an object's card on a view: what the view stores for it, else `CARD`. */
export function cardSize(view: View, objectId: string): Size {
  return view.sizes !== undefined && Object.hasOwn(view.sizes, objectId) ? view.sizes[objectId]! : CARD
}

/**
 * Give one card of a view another size, for the room its text needs, and optionally another
 * place with it. Refused when the card would then overlap another one or come closer than
 * `CARD_GAP`: the card keeps the size it has.
 */
export function resizeCard(ws: Workspace, viewId: string, objectId: string, size: Size, to?: Point): Workspace {
  const view = findView(ws, viewId)
  if (!view || !isPlaced(view, objectId) || !isSize(size)) return ws
  const old = view.positions[objectId]!
  const position = to && Number.isFinite(to.x) && Number.isFinite(to.y) ? { x: to.x, y: to.y } : old
  const before = cardSize(view, objectId)
  const same = before.width === size.width && before.height === size.height && old.x === position.x && old.y === position.y
  if (same || !isFree(view, position, objectId, size)) return ws
  const moved = { ...view, positions: { ...view.positions, [objectId]: position } }
  return { ...ws, views: replaceView(ws, withSize(moved, objectId, size)) }
}

/** One card of an arrangement: where its top-left corner goes, and how large it is. */
export interface ArrangedCard {
  object: string
  to: Point
  size: Size
}

/**
 * Put cards of one view at new places with new sizes, all in one change. Cards not listed stay
 * where they are, with their size. The whole arrangement is refused when a listed object is not
 * on the view (or is listed twice), a place or size is not a finite number (sizes above zero), or
 * two cards of the view would overlap or come closer than `CARD_GAP`; a part and the owner's card
 * it stands in on an interconnection view (SysML 4/10) lie on each other by design.
 */
export function arrangeView(ws: Workspace, viewId: string, cards: readonly ArrangedCard[]): Workspace {
  const view = findView(ws, viewId)
  if (!view) return ws
  const listed = new Set<string>()
  const positions = { ...view.positions }
  const sizes = { ...view.sizes }
  let changed = false
  for (const { object, to, size } of cards) {
    if (!isPlaced(view, object) || listed.has(object)) return ws
    if (!Number.isFinite(to.x) || !Number.isFinite(to.y) || !isSize(size)) return ws
    listed.add(object)
    const old = positions[object]!
    const oldSize = cardSize(view, object)
    if (old.x !== to.x || old.y !== to.y || oldSize.width !== size.width || oldSize.height !== size.height) {
      changed = true
    }
    positions[object] = { x: to.x, y: to.y }
    if (size.width === CARD.width && size.height === CARD.height) delete sizes[object]
    else put(sizes, object, { width: size.width, height: size.height })
  }
  if (!changed) return ws
  const { sizes: _old, ...rest } = view
  const arranged: View = { ...rest, positions, ...(Object.keys(sizes).length > 0 && { sizes }) }
  // A note stuck on a card may lie over any card.
  const ids = Object.keys(positions).filter((id) => stuckTo(arranged, id) === undefined)
  const nested = nestedCards(ws, arranged)
  const boxes = ids.map((id) => ({ ...positions[id]!, ...cardSize(arranged, id) }))
  const places = new ByPlace(boxes)
  for (const [i, a] of boxes.entries()) {
    for (const j of places.near(a, CARD_GAP)) {
      if (j > i && !apart(a, a, boxes[j]!, boxes[j]!) && !oneInOther(nested, ids[i]!, ids[j]!)) return ws
    }
  }
  return { ...ws, views: replaceView(ws, arranged) }
}

/**
 * Put an object somewhere else on one view. A place too close to another card is refused, but
 * for a sticky note stuck on a card, which may lie over cards. The notes stuck on it go along,
 * the same way. `alone`: notes that are moved by themselves in the same change, which do not go
 * along.
 */
export function moveObject(
  ws: Workspace,
  viewId: string,
  objectId: string,
  position: Point,
  alone: ReadonlySet<string> = new Set(),
): Workspace {
  const view = findView(ws, viewId)
  if (!view || !isPlaced(view, objectId)) return ws
  const old = view.positions[objectId]!
  if (old.x === position.x && old.y === position.y) return ws
  const notes = notesOn(view, objectId).filter((note) => !alone.has(note))
  const stuck = stuckTo(view, objectId) !== undefined
  // A part in its owner's card on an interconnection view (SysML 4/10) is in neither's way.
  if (!stuck && !isFreeOf(view, position, cardSize(view, objectId), new Set([objectId, ...nestedWith(ws, view, objectId)]))) return ws
  const positions = { ...view.positions, [objectId]: { x: position.x, y: position.y } }
  for (const note of notes) {
    const was = positions[note]!
    positions[note] = { x: was.x + position.x - old.x, y: was.y + position.y - old.y }
  }
  return { ...ws, views: replaceView(ws, { ...view, positions }) }
}

/** Several cards moved in one go (one drag): a note moved itself does not also go along with its card. */
export function moveObjects(ws: Workspace, viewId: string, moves: readonly { object: string; to: Point }[]): Workspace {
  const alone = new Set(moves.map((move) => move.object))
  return moves.reduce((moved, { object, to }) => moveObject(moved, viewId, object, to, alone), ws)
}

/** The sticky notes stuck on a card of a view. */
export function notesOn(view: View, objectId: string): string[] {
  return Object.entries(view.attached ?? {})
    .filter(([, on]) => on === objectId)
    .map(([note]) => note)
}

/** How far a note looks for a free place around the one it is wanted at, in steps of `CARD_GAP`. */
const NOTE_REACH = 20

/** How far a card looks whose place was taken while its side was apart (bringTogether.ts): a large card further than a note. */
const CARD_REACH = 100

/** The free place on a view nearest to a wanted one, for a card of a size: its own unless said; none anywhere near. */
export function freePlaceNear(ws: Workspace, viewId: string, objectId: string, wanted: Point, size?: Size): Point | undefined {
  const view = findView(ws, viewId)
  if (!view || !Number.isFinite(wanted.x) || !Number.isFinite(wanted.y)) return undefined
  if (stuckTo(view, objectId) !== undefined) return wanted
  return nearestFree(view, objectId, wanted, { size, except: nestedWith(ws, view, objectId), reach: CARD_REACH })
}

/**
 * The free place for a card nearest to a wanted one, on a grid of `CARD_GAP` around it, nearest
 * first, then from the top left; none within `reach` steps.
 */
function nearestFree(view: View, objectId: string, wanted: Point, { size = cardSize(view, objectId), except = [], reach = NOTE_REACH }: { size?: Size; except?: Iterable<string>; reach?: number } = {}): Point | undefined {
  const own = new Set([objectId, ...except])
  const fits = (at: Point) => isFreeOf(view, at, size, own)
  if (fits(wanted)) return wanted
  for (let ring = 1; ring <= reach; ring++) {
    const around: Point[] = []
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) around.push({ x: wanted.x + dx * CARD_GAP, y: wanted.y + dy * CARD_GAP })
      }
    }
    const distance = (at: Point) => (at.x - wanted.x) ** 2 + (at.y - wanted.y) ** 2
    const found = around.filter(fits).sort((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x)[0]
    if (found) return found
  }
  return undefined
}

/**
 * Stick a sticky note on another card of a view: it then goes where that card goes
 * (`moveObject`), and may lie over it or any card. `to`: where the note is put at the same time.
 * Refused for what is no sticky note, a card that is one, the note itself and a card not on the
 * view.
 */
export function attachNote(ws: Workspace, viewId: string, noteId: string, objectId: string, to?: Point): Workspace {
  const view = findView(ws, viewId)
  const object = (id: string) => objectById(ws, id)
  if (!view || noteId === objectId || !isPlaced(view, noteId) || !isPlaced(view, objectId)) return ws
  if (!isStickyNote(object(noteId)) || isStickyNote(object(objectId))) return ws
  const placed = notePlaced(view, noteId, to, false)
  if (!placed) return ws
  if (placed === view && stuckTo(view, noteId) === objectId) return ws
  return { ...ws, views: replaceView(ws, withAttached(placed, { ...placed.attached, [noteId]: objectId })) }
}

/**
 * Take a sticky note off the card it is stuck on. Loose, it keeps its gap as any card: `to`,
 * where it is put at the same time, must be free; without, it stays where it is, or goes to
 * the free place nearest when it lies over a card.
 */
export function detachNote(ws: Workspace, viewId: string, noteId: string, to?: Point): Workspace {
  const view = findView(ws, viewId)
  if (!view?.attached || stuckTo(view, noteId) === undefined) return ws
  const { [noteId]: _gone, ...rest } = view.attached
  const loose = withAttached(view, rest)
  const at = view.positions[noteId]!
  const placed = notePlaced(loose, noteId, to ?? nearestFree(loose, noteId, at) ?? at, to !== undefined)
  if (!placed) return ws
  return { ...ws, views: replaceView(ws, placed) }
}

/**
 * Give an object's card a colour to be filled with; none: the theme's card again. A sticky note
 * is yellow paper without one, so yellow is none there.
 */
export function fillObject(ws: Workspace, objectId: string, colour: FillColour | undefined): Workspace {
  const object = objectById(ws, objectId)
  if (!object || (colour !== undefined && !isFillColour(colour))) return ws
  const wanted = colour === 'yellow' && isStickyNote(object) ? undefined : colour
  if (object.fill === wanted) return ws
  const { fill: _old, ...rest } = object
  const changed: ModelObject = wanted === undefined ? rest : { ...rest, fill: wanted }
  return { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? changed : o)) } }
}

/** The view with a note put at a place (when it must be free, if it is); itself without a place. */
function notePlaced(view: View, noteId: string, to: Point | undefined, free = true): View | undefined {
  if (!to) return view
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y) || (free && !isFree(view, to, noteId))) return undefined
  const old = view.positions[noteId]!
  if (old.x === to.x && old.y === to.y) return view
  return { ...view, positions: { ...view.positions, [noteId]: { x: to.x, y: to.y } } }
}

/** A view with these notes stuck on cards; without the key when there are none. */
function withAttached(view: View, attached: Record<string, string>): View {
  const { attached: _old, ...rest } = view
  return Object.keys(attached).length > 0 ? { ...rest, attached } : rest
}

/**
 * Every view without the notes stuck where they may no longer be: on a card that is gone from
 * the view or has become a sticky note, or a note that has become something else.
 */
function keptAttached(ws: Workspace): Workspace {
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  let changed = false
  const views = ws.views.map((view) => {
    if (!view.attached) return view
    const kept = Object.entries(view.attached).filter(
      ([note, on]) =>
        isPlaced(view, note) && isPlaced(view, on) && sticksOn(objects.get(note), objects.get(on)),
    )
    if (kept.length === Object.keys(view.attached).length) return view
    changed = true
    // A note no longer stuck keeps its gap as any card: off a card it lay over.
    let loose = withAttached(view, Object.fromEntries(kept))
    for (const note of Object.keys(view.attached)) {
      if (stuckTo(loose, note) !== undefined || !isPlaced(loose, note)) continue
      const at = loose.positions[note]!
      const free = nearestFree(loose, note, at) ?? at
      loose = { ...loose, positions: { ...loose.positions, [note]: free } }
    }
    return loose
  })
  return changed ? { ...ws, views } : ws
}

/** Give an object another name. Its id stays. */
export function renameObject(ws: Workspace, objectId: string, name: string): Workspace {
  const trimmed = name.trim()
  const object = objectById(ws, objectId)
  // A gathered box is named in its source (J99).
  if (!object || trimmed === '' || trimmed === object.name || object.sources !== undefined) return ws
  const objects = ws.model.objects.map((o) => (o === object ? { ...o, name: trimmed } : o))
  return { ...ws, model: { ...ws.model, objects } }
}

/**
 * Change what an object says about itself, in one go: its name and what C4 asks besides
 * (`ObjectDetails`). A detail left out stays as it is; an empty text takes it away. Technology
 * is for containers and components, "external" for people and software systems: the other one
 * is ignored. An empty name is refused.
 */
export function editObject(ws: Workspace, objectId: string, name: string, details: ObjectDetails = {}): Workspace {
  const object = objectById(ws, objectId)
  // A gathered box (J99) says its name, description and external as its sources do: the rest is free.
  if (object?.sources !== undefined) {
    const { description: _d, external: _e, technology: _t, ...free } = details
    const { sources, ...own } = object
    const bare = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? own : o)) } }
    const edited = editObject(bare, objectId, object.name, free)
    if (edited === bare) return ws
    return { ...edited, model: { ...edited.model, objects: edited.model.objects.map((o) => (o.id === objectId ? { ...o, sources } : o)) } }
  }
  const trimmed = name.trim()
  if (!object || trimmed === '') return ws
  const { description: _d, technology: _t, external: _e, shape: _s, columns: _c, instances: _i, uml: _u, sysml: _y, fill, ...rest } = object
  const description = details.description === undefined ? object.description : details.description.trim()
  const technology =
    details.technology === undefined || !hasTechnology(object.kind) ? object.technology : details.technology.trim()
  const external = details.external === undefined || !canBeExternal(object.kind) ? object.external : details.external
  // Said, the new count ('' none); not said, as it was. A deployment node's only (J84).
  const instances =
    object.kind !== 'deploymentNode' ? undefined : details.instances === undefined ? object.instances : tidyInstances(details.instances)
  // Said empty: the plain rectangle again. Not said, or no shape there is: as it was.
  const shape =
    details.shape === '' ? undefined : isBoxShape(details.shape) && canHaveShape(object.kind) ? details.shape : object.shape
  // Columns are a table's: said, they are the new ones; not said, they stay; no table, none.
  const columns = shape !== 'table' ? [] : details.columns === undefined ? (object.columns ?? []) : tidyColumns(details.columns)
  // Said, what it is in UML now (`null`: nothing); not said, as it was.
  const uml = details.uml === undefined ? object.uml : tidyUmlElement(details.uml)
  // So in SysML v2: said, what it is now (`null`: nothing); not said, as it was.
  // What it keeps of the text it was imported from stays, unless said (SysML 2/10).
  const sysml = details.sysml === undefined ? object.sysml : keptSysmlSource(tidySysmlElement(details.sysml), object.sysml)
  const changed: ModelObject = {
    ...rest,
    name: trimmed,
    ...(description && { description }),
    ...(technology && { technology }),
    ...(instances !== undefined && { instances }),
    ...(external === true && { external: true }),
    ...(shape !== undefined && { shape }),
    ...(columns.length > 0 && { columns }),
    ...(uml !== undefined && { uml }),
    ...(sysml !== undefined && { sysml }),
    // A yellow note that becomes another shape is filled yellow, as it looked.
    ...(fill !== undefined ? { fill } : isStickyNote(object) && shape !== 'stickyNote' ? { fill: 'yellow' as const } : {}),
  }
  const same =
    changed.fill === object.fill &&
    sameColumns(changed.columns, object.columns) &&
    sameUml(changed.uml, object.uml) &&
    sameSysml(changed.sysml, object.sysml) &&
    changed.shape === object.shape &&
    changed.name === object.name &&
    changed.description === object.description &&
    changed.technology === object.technology &&
    changed.instances === object.instances &&
    (changed.external === true) === (object.external === true)
  if (same) return ws
  return keptAttached({ ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? changed : o)) } })
}

/** Delete connections from the model, and with that from every diagram. */
export function removeConnections(ws: Workspace, connectionIds: readonly string[]): Workspace {
  const gone = new Set(ws.model.connections.filter((c) => connectionIds.includes(c.id)).map((c) => c.id))
  if (gone.size === 0) return ws
  return withoutOrphanedConstraints(
    keptSteps({
      model: { ...ws.model, connections: ws.model.connections.filter((c) => !gone.has(c.id)) },
      views: ws.views.map((v) =>
        v.connections.some((id) => gone.has(id)) ? { ...v, connections: v.connections.filter((id) => !gone.has(id)) } : v,
      ),
    }),
  )
}

/**
 * Without the constraints on connections that are gone (#42): a constraint goes with what it
 * constrains, a connection's as a box's goes with its box.
 */
function withoutOrphanedConstraints(ws: Workspace): Workspace {
  const connections = new Set(ws.model.connections.map((c) => c.id))
  const orphans = ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint' && o.uml.connection !== undefined && !connections.has(o.uml.connection)).map((o) => o.id)
  return orphans.length === 0 ? ws : removeObjects(ws, orphans)
}

/**
 * Give an object its icons, in the order they are shown. Refused when a name has not the form of
 * an icon's name, one is named twice or there are more than `MAX_ICONS`. No icons: the object
 * carries none.
 */
export function setObjectIcons(ws: Workspace, objectId: string, icons: readonly string[]): Workspace {
  const object = objectById(ws, objectId)
  // A sticky note is its text alone: no icons.
  if (!object || isStickyNote(object) || !validIcons(ws, icons)) return ws
  const before = object.icons ?? []
  if (before.length === icons.length && before.every((icon, i) => icon === icons[i])) return ws
  const { icons: _old, ...rest } = object
  const changed: ModelObject = icons.length > 0 ? { ...rest, icons: [...icons] } : rest
  return { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? changed : o)) } }
}

/**
 * Delete objects from the model: with everything inside them, their connections and the views
 * about them, from every view.
 */
export function removeObjects(ws: Workspace, objectIds: readonly string[]): Workspace {
  const gone = new Set(
    ws.model.objects
      .filter((o) => ancestors(ws, o.id).some((a) => objectIds.includes(a.id)))
      .map((o) => o.id),
  )
  if (gone.size === 0) return ws
  const connections = ws.model.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to))
  const kept = new Set(connections.map((c) => c.id))
  // A System Context view (J95) goes with its box.
  const views = ws.views
    .filter((v) => (v.scope === undefined || !gone.has(v.scope)) && (v.context === undefined || !gone.has(v.context)))
    .map((v) => withoutCards(v, gone, kept))
  return withoutOrphanedConstraints(keptSteps(keptAttached({ model: { objects: ws.model.objects.filter((o) => !gone.has(o.id)), connections }, views })))
}

/** A view without some cards: their places, sizes and places in frames, and with the connections of `kept` only. */
function withoutCards(view: View, gone: ReadonlySet<string>, kept: ReadonlySet<string>): View {
  const { sizes: oldSizes, deployed: oldDeployed, around: oldAround, leftOff: oldLeftOff, ...rest } = view
  const sizes = Object.entries(oldSizes ?? {}).filter(([id]) => !gone.has(id))
  const deployed = (oldDeployed ?? []).filter((id) => !gone.has(id))
  const around = (oldAround ?? []).filter((id) => !gone.has(id))
  const leftOff = (oldLeftOff ?? []).filter((id) => !gone.has(id))
  return withGroups(
    {
      ...rest,
      positions: Object.fromEntries(Object.entries(view.positions).filter(([id]) => !gone.has(id))),
      connections: view.connections.filter((id) => kept.has(id)),
      ...(sizes.length > 0 && { sizes: Object.fromEntries(sizes) }),
      ...(deployed.length > 0 && { deployed }),
      ...(around.length > 0 && { around }),
      ...(leftOff.length > 0 && { leftOff }),
    },
    without(view.groups ?? [], gone),
  )
}

/**
 * "Delete" on cards of a view. An object is at home on the first view of the box it is a part
 * of (the Overview for one that stands in no box): there it is deleted from the model, from
 * every view (`removeObjects`). On any other view only its card is taken off, and the object
 * stays; but a part of the view's own box goes with its last card on the views of that box.
 * On a view inside a box, a card from outside that box stays: it is deleted on its own diagram;
 * but a flow (J13) lets any card go, and the steps that end at it with it.
 * An infrastructure node has no such home, as nothing puts it on a view by itself (J82): Delete
 * takes its card off any view, and deletes it on the last view it stands on.
 */
export function removeCards(ws: Workspace, viewId: string, objectIds: readonly string[]): Workspace {
  const view = findView(ws, viewId)
  if (!view) return ws
  const objectOf = (id: string) => objectById(ws, id)
  // On a flow (J13) any card comes off: what it holds are the ends of its steps.
  const cards = [...new Set(objectIds)].filter(
    (id) => isPlaced(view, id) && (view.scope === undefined || view.flow !== undefined || view.interaction !== undefined || holds(ws, view, id) || isInfrastructureNode(objectOf(id))),
  )
  // The first Overview shows every box that stands in no other, also before it was opened again.
  const elsewhere = (id: string) =>
    view.scope === undefined || ws.views.some((v) => v !== view && v.scope === view.scope && isPlaced(v, id))
  // A port is a point of its box's border, on every view its box is on (J109): it is deleted.
  const isBordering = (id: string) => isPort(objectOf(id)) && (isPlaced(view, objectOf(id)!.parent ?? '') || objectOf(id)!.parent === view.scope)
  const deleted = cards.filter((id) =>
    isInfrastructureNode(objectOf(id))
      ? !ws.views.some((v) => v !== view && isPlaced(v, id))
      : isBordering(id) || (objectOf(id)?.parent === view.scope && (view.name === undefined || !elsewhere(id))),
  )
  const pruned = removeObjects(ws, deleted)
  const left = findView(pruned, viewId)
  const off = new Set(cards.filter((id) => left && isPlaced(left, id)))
  if (!left || off.size === 0) return pruned
  const kept = new Set(pruned.model.connections.filter((c) => !off.has(c.from) && !off.has(c.to)).map((c) => c.id))
  // On a flow the steps that end at a card taken off go with it.
  return keptSteps(keptAttached({ ...pruned, views: replaceView(pruned, withoutCards(left, off, kept)) }))
}

/**
 * Take cards off a view and nothing else: their places, sizes, frames and connections, a note
 * stuck on one. The objects stay in the model. For what keeps a view to something else (the
 * cards of a view of an interaction to its lifelines, J112), not for "Delete" (`removeCards`).
 */
export function takeCardsOff(ws: Workspace, viewId: string, objectIds: readonly string[]): Workspace {
  const view = findView(ws, viewId)
  const gone = new Set(objectIds.filter((id) => view && isPlaced(view, id)))
  if (!view || gone.size === 0) return ws
  const kept = new Set(ws.model.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to)).map((c) => c.id))
  return keptAttached({ ...ws, views: replaceView(ws, withoutCards(view, gone, kept)) })
}

/**
 * Whether a card can be left off a view (J94), "Left off this view": a card the diagram brings by
 * itself. On the Overview's first view a box that stands in no other (but an infrastructure or a
 * deployment node, which nothing brings, J82, J83); on any view inside a box a card from outside
 * its frame; on a System Context view (J95) any card but its own box. A part of the opened box only
 * on an added view of it (a cross-cutting part such as logging, owner's call 2026-12-05): on the
 * first view a part keeps its delete. Nothing on a flow, where Delete takes any card off.
 */
export function canLeaveOff(ws: Workspace, viewId: string, objectId: string): boolean {
  const view = findView(ws, viewId)
  const object = objectById(ws, objectId)
  if (!view || !object || view.flow || view.interaction || !isPlaced(view, objectId)) return false
  // A System Context view (J95): any card but its own box, which the view is about.
  if (view.context !== undefined) return objectId !== view.context
  if (view.scope === undefined) {
    return view.name === undefined && object.parent === undefined && !isInfrastructureNode(object) && !isDeploymentNode(object)
  }
  // A port stands on its box's border wherever the box is (J109): never left off by itself.
  if (!holds(ws, view, objectId)) return true
  return view.name !== undefined && !isPort(object)
}

/**
 * Leave cards off a view (J94): their cards and connections go, and the
 * view writes them down (`View.leftOff`), so that it never brings them back. The objects stay in
 * the model and on their other views. A card that cannot be left off (`canLeaveOff`) stays.
 */
export function leaveOff(ws: Workspace, viewId: string, objectIds: readonly string[]): Workspace {
  const view = findView(ws, viewId)
  const off = [...new Set(objectIds)].filter((id) => canLeaveOff(ws, viewId, id))
  if (!view || off.length === 0) return ws
  const gone = new Set(off)
  const kept = new Set(ws.model.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to)).map((c) => c.id))
  const without = withoutCards(view, gone, kept)
  const left: View = { ...without, leftOff: [...(view.leftOff ?? []), ...off] }
  return keptAttached({ ...ws, views: replaceView(ws, left) })
}

/**
 * Show a card that was left off a view again (J94): where the diagram puts it by itself (around
 * the frame, on the Overview's grid), else at a free place.
 */
export function showAgain(ws: Workspace, viewId: string, objectId: string): Workspace {
  const view = findView(ws, viewId)
  if (!view?.leftOff?.includes(objectId)) return ws
  const { leftOff: old, ...rest } = view
  const leftOff = old!.filter((id) => id !== objectId)
  const back = syncView({ ...ws, views: replaceView(ws, { ...rest, ...(leftOff.length > 0 && { leftOff }) }) }, viewId)
  const now = findView(back, viewId)
  return now && !isPlaced(now, objectId) ? placeObject(back, viewId, objectId) : back
}

/**
 * The workspace without what views say they leave off but show after all, or what is no longer
 * there: a card put back by hand ("Add existing object", an import), a deleted object.
 */
export function keptLeftOff(ws: Workspace): Workspace {
  let changed = false
  const views = ws.views.map((view) => {
    if (view.leftOff === undefined || !Array.isArray(view.leftOff)) return view
    const leftOff = view.leftOff.filter((id) => objectById(ws, id) !== undefined && !isPlaced(view, id))
    if (leftOff.length === view.leftOff.length && !view.flow) return view
    changed = true
    const { leftOff: _old, ...rest } = view
    return leftOff.length > 0 && !view.flow ? { ...rest, leftOff } : rest
  })
  return changed ? { ...ws, views } : ws
}

// Moving a box into another box, or out to the top (J121). Everything is a box, so any box may
// stand in any other; the model refuses only what it cannot hold: a box inside itself, by any way
// round (`validateWorkspace`). The box keeps its id, its parts and its connections.

/**
 * Whether a box can move into another (`into`), or out to the top (`into` undefined): both are
 * there, it is not there already, and `into` is neither the box nor inside it.
 */
export function canMoveInto(ws: Workspace, objectId: string, into: string | undefined): boolean {
  const object = objectById(ws, objectId)
  if (!object || object.parent === into) return false
  if (into === undefined) return true
  return objectById(ws, into) !== undefined && !ancestors(ws, into).some((above) => above.id === objectId)
}

/**
 * The boxes a box can be moved into, in the model's order (J121): every box it may move into
 * (`canMoveInto`) but a sticky note and a UML port, which hold nothing. "The top" is not among
 * them: it is no box.
 */
export function moveTargets(ws: Workspace, objectId: string): ModelObject[] {
  if (!objectById(ws, objectId)) return []
  return ws.model.objects.filter((o) => !isStickyNote(o) && !isPort(o) && canMoveInto(ws, objectId, o.id))
}

/**
 * Move a box into another box (`into`), or out to the top (`into` undefined). It keeps its id, its
 * parts and its connections; what refers to it by its id (flows, decisions, tags) stays. The views
 * follow as `syncView` says: on the first view of the box it stood in (the Overview's for none) it
 * is a part no more, so its card goes there, and comes back around the frame when a connection
 * brings it; on the first view of the box it moves into it is placed among the parts (that view is
 * made when it was never opened), and on the Overview's it comes by itself. A card any view may no
 * longer show (`canShow`: the box it now stands in, on a view inside it) goes; a frame holds only
 * what is inside its view's box, and a node deploys only what is not inside it. Every other card
 * stays: an added view shows what was put on it. Anything `canMoveInto` refuses changes nothing.
 */
export function moveInto(ws: Workspace, objectId: string, into: string | undefined): Workspace {
  if (!canMoveInto(ws, objectId, into)) return ws
  const from = objectById(ws, objectId)!.parent
  const objects = ws.model.objects.map((o) => {
    if (o.id !== objectId) return o
    const { parent: _old, ...rest } = o
    return into === undefined ? rest : { ...rest, parent: into }
  })
  let moved: Workspace = { ...ws, model: { ...ws.model, objects } }
  // The first view of the box it stood in: no longer its home.
  const home = (scope: string | undefined) => (scope === undefined ? findView(moved, ROOT_VIEW_ID) : findViewInside(moved, scope))
  const left = home(from)?.id
  moved = { ...moved, views: moved.views.map((view) => afterMove(moved, view, view.id === left ? objectId : undefined)) }
  // The first view of the box it goes into: placed among the parts, as one made there is.
  if (into !== undefined) {
    moved = ensureViewInside(moved, into)
    const arrived = findViewInside(moved, into)!
    const taken = isPlaced(arrived, objectId) ? afterMove(moved, arrived, objectId) : arrived
    moved = placeObject({ ...moved, views: replaceView(moved, taken) }, arrived.id, objectId)
  }
  for (const id of [left, home(into)?.id]) if (id !== undefined) moved = syncView(moved, id)
  return keptSteps(keptAttached(moved))
}

/**
 * A view after a box moved (`moveInto`): without the cards it may no longer show and without
 * `takeOff`, its frames holding only what is inside its box, its node deploying only what it may.
 */
function afterMove(ws: Workspace, view: View, takeOff: string | undefined): View {
  const gone = new Set(
    Object.keys(view.positions).filter((id) => id === takeOff || !canShow(ws, view, objectById(ws, id)!)),
  )
  // Asked of every view, of which a box that moves leaves few: the connections are gone through for those alone.
  const kept = () => new Set(ws.model.connections.filter((c) => !gone.has(c.from) && !gone.has(c.to)).map((c) => c.id))
  let after = gone.size > 0 ? withoutCards(view, gone, kept()) : view
  if (after.scope !== undefined && after.groups !== undefined) {
    const outside = new Set(after.groups.flatMap((g) => g.members).filter((id) => !holds(ws, after, id)))
    if (outside.size > 0) after = withGroups(after, without(after.groups ?? [], outside))
  }
  if (after.deployed !== undefined && !after.deployed.every((id) => deploys(ws, after, id))) {
    const { deployed: old, ...rest } = after
    const deployed = old!.filter((id) => deploys(ws, after, id))
    after = deployed.length > 0 ? { ...rest, deployed } : rest
  }
  return after
}

// Changing a box's kind (#58, J122): a plain box of a sketch becomes a C4 element, a container a
// software system. Everything is a box, so any kind may stand anywhere and hold anything; the model
// refuses only what it cannot keep (`kindChangeProblem`). The box keeps its id, name, description,
// tags, decisions, parts and connections; what the new kind cannot carry goes.

/**
 * What a box is: its kind, its outline and what it is in UML and in SysML, as a shape of a library
 * says ("Add shape"). With a technology a shape of the Code library starts with ("Rust struct"), and
 * an icon of a cloud's library (the shape `icon`).
 */
export interface BoxKind {
  kind: ElementKind
  /** Its outline; the plain rectangle (or a person's figure) without. */
  shape?: BoxShape
  /** What it is in UML: a class, a state. Nothing in UML without. */
  uml?: UmlMetaclass
  /** The kind of a pseudostate, with `uml` Pseudostate only. */
  pseudostate?: PseudostateKind
  /** What it is in SysML v2: a part def, a port (SysML 1/10). Nothing in SysML without. */
  sysml?: SysmlMetaclass
  /** What it is made with now: for code, its language and construct. Else the one it had, where the new kind has one. */
  technology?: string
  /** The icon a cloud's shape shows (`icon`); its icons stay as they were without. */
  icon?: string
}

/** A kind in a few words, with its article: "a container", "a cylinder", "a UML class", "a SysML part definition". */
export function kindInWords(box: { kind: ElementKind; shape?: BoxShape; uml?: { metaclass: string; kind?: string }; sysml?: { metaclass: string }; svg?: unknown }): string {
  // Kept as drawn (J181): a drawing until it is converted to a shape of ours.
  if (box.svg !== undefined) return 'a drawing'
  const words = (name: string) => name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()
  const KIND: Record<ElementKind, string> = {
    box: 'box',
    person: 'person',
    softwareSystem: 'software system',
    container: 'container',
    component: 'component',
    code: 'code element',
    infrastructureNode: 'infrastructure node',
    deploymentNode: 'deployment node',
  }
  const said = box.uml
    ? `UML ${box.uml.kind ? `${words(box.uml.kind)} ` : ''}${words(box.uml.metaclass)}`
    : box.sysml
      ? `SysML ${words(box.sysml.metaclass)}`
      : box.shape === undefined
      ? KIND[box.kind]
      : box.kind === 'box'
        ? words(box.shape)
        : `${KIND[box.kind]} drawn as a ${words(box.shape)}`
  return `${/^[aeiou]/i.test(said) && !said.startsWith('UML') ? 'an' : 'a'} ${said}`
}

/**
 * Why a box cannot become that kind, in a sentence; nothing when it can. Refused: a box that is
 * not there, one that is that kind already, a box gathered from another workspace (its kind is
 * its source's, J99), what the model cannot keep (an outline on a person or code, a technology on
 * a kind without one, a pseudostate without its kind) and what cannot stand where it stands or
 * hold what it holds: a sticky note and a port (UML's, or SysML's port usage) hold nothing, and a
 * port stands on the border of the box it is in. C4's and SysML's rules never refuse: they may
 * warn (hints), as about any box.
 */
export function kindChangeProblem(ws: Workspace, objectId: string, to: BoxKind): string | undefined {
  const object = objectById(ws, objectId)
  if (!object) return `There is no box ${objectId}.`
  if (!KINDS.includes(to.kind)) return `There is no kind ${String(to.kind)}.`
  if (to.shape !== undefined && !isBoxShape(to.shape)) return `There is no outline ${String(to.shape)}.`
  if (to.shape !== undefined && !canHaveShape(to.kind)) return `${capital(kindInWords({ kind: to.kind }))} has no outline of its own.`
  if (to.technology !== undefined && to.technology.trim() !== '' && !hasTechnology(to.kind)) return `${capital(kindInWords({ kind: to.kind }))} has no technology.`
  if (to.uml !== undefined && !(UML_METACLASSES as readonly string[]).includes(to.uml)) return `There is no UML metaclass ${String(to.uml)}.`
  if (to.uml === 'Pseudostate' && !isPseudostateKind(to.pseudostate)) return 'A pseudostate needs its kind: initial, choice, fork, join and so on.'
  if (to.uml !== 'Pseudostate' && to.pseudostate !== undefined) return 'Only a pseudostate has a kind.'
  if (to.sysml !== undefined && !(SYSML_METACLASSES as readonly string[]).includes(to.sysml)) return `There is no SysML metaclass ${String(to.sysml)}.`
  if (sameKind(object, to)) return `"${object.name}" is ${kindInWords(object)} already.`
  if (object.sources !== undefined) {
    return `"${object.name}" is gathered from "${object.sources[0]!.workspaceName}": its kind is what its source says.`
  }
  const port = isPort({ ...(to.uml !== undefined && { uml: { metaclass: to.uml } }), ...(to.sysml !== undefined && { sysml: { metaclass: to.sysml } }) })
  if (port && object.parent === undefined) {
    return `A port stands on the border of a box, and "${object.name}" stands in none.`
  }
  const parts = ws.model.objects.filter((o) => o.parent === objectId).length
  const holdsNothing = to.shape === 'stickyNote' ? 'a sticky note' : port ? 'a port' : undefined
  if (holdsNothing !== undefined && parts > 0) {
    return `"${object.name}" holds ${parts} ${parts === 1 ? 'box' : 'boxes'}, and ${holdsNothing} holds none.`
  }
  return undefined
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Whether a box is that kind already: its kind, outline, metaclasses and pseudostate, its icon and code's technology where said. */
function sameKind(object: ModelObject, to: BoxKind): boolean {
  return (
    // A box kept as drawn (J181) is no kind of ours yet: any is one to convert it to.
    object.svg === undefined &&
    object.kind === to.kind &&
    object.shape === to.shape &&
    object.uml?.metaclass === to.uml &&
    object.uml?.kind === to.pseudostate &&
    object.sysml?.metaclass === to.sysml &&
    (to.icon === undefined || object.icons?.[0] === to.icon) &&
    (to.technology === undefined || (object.technology ?? '') === to.technology.trim())
  )
}

/**
 * The box as that kind: what the new kind cannot carry left out, nothing else changed. Its UML and
 * its SysML alike: the parts the new metaclass has too stay (`tidyUmlElement`,
 * `tidySysmlElement`), and a kind with no metaclass of theirs has none of their data.
 */
function changedKind(object: ModelObject, to: BoxKind): ModelObject {
  // Its drawing (J181) goes: it is a shape of ours now.
  const { technology: _t, external: _e, shape: _s, columns: _c, instances: _i, uml: _u, sysml: _y, icons: _icons, svg: _svg, ...rest } = object
  const technology = !hasTechnology(to.kind) ? undefined : to.technology !== undefined && to.technology.trim() !== '' ? to.technology.trim() : object.technology
  const shape = canHaveShape(to.kind) ? to.shape : undefined
  const uml = to.uml === undefined ? undefined : tidyUmlElement({ ...object.uml, metaclass: to.uml, kind: to.pseudostate })
  const sysml = to.sysml === undefined ? undefined : tidySysmlElement({ ...object.sysml, metaclass: to.sysml })
  const icons = to.icon !== undefined ? [to.icon] : object.icons
  return {
    ...rest,
    kind: to.kind,
    ...(technology !== undefined && { technology }),
    ...(object.external === true && canBeExternal(to.kind) && { external: true }),
    ...(shape !== undefined && { shape }),
    ...(shape === 'table' && object.columns !== undefined && { columns: object.columns }),
    ...(object.instances !== undefined && to.kind === 'deploymentNode' && { instances: object.instances }),
    ...(uml !== undefined && { uml }),
    ...(sysml !== undefined && { sysml }),
    ...(icons !== undefined && { icons }),
  }
}

/**
 * What a box lost when it became another kind, in words: "its technology "Go"", "its instances
 * "2"", "its columns", "its UML data", "some of its UML data", the same of its SysML data,
 * "external". Its outline is not among them: it is the kind's.
 */
export function droppedByKindChange(before: ModelObject, after: ModelObject): string[] {
  const dropped: string[] = []
  if (before.technology !== undefined && after.technology === undefined) dropped.push(`its technology "${before.technology}"`)
  if (before.external === true && after.external !== true) dropped.push('"external"')
  if (before.instances !== undefined && after.instances === undefined) dropped.push(`its instances "${before.instances}"`)
  if (before.columns !== undefined && after.columns === undefined) dropped.push('its columns')
  if (before.uml !== undefined) {
    const kept = (uml: UmlElement | undefined) => Object.keys(uml ?? {}).filter((key) => key !== 'metaclass' && key !== 'kind')
    const lost = kept(before.uml).filter((key) => !kept(after.uml).includes(key))
    if (after.uml === undefined && kept(before.uml).length > 0) dropped.push('its UML data')
    else if (lost.length > 0) dropped.push('some of its UML data')
  }
  if (before.sysml !== undefined) {
    const kept = (sysml: SysmlElement | undefined) => Object.keys(sysml ?? {}).filter((key) => key !== 'metaclass')
    const lost = kept(before.sysml).filter((key) => !kept(after.sysml).includes(key))
    if (after.sysml === undefined && kept(before.sysml).length > 0) dropped.push('its SysML data')
    else if (lost.length > 0) dropped.push('some of its SysML data')
  }
  return dropped
}

/**
 * Change what kind a box is (`kindChangeProblem` says what is refused, which changes nothing). It
 * keeps its id, name, description, fill, tags, decisions, parts and connections, and where the new
 * kind carries them its technology, "external", instances, columns and the UML and SysML data its
 * metaclasses have; the outline is the one of the kind (`to.shape`). The views follow as `syncView` says: a
 * deployment node that is one no more deploys nothing, a container that is no container is
 * deployed nowhere, frames hold only what their box holds, and the first views of the box it
 * stands in and of the box itself bring what they show by themselves (a box that is no
 * infrastructure node comes onto the Overview).
 */
export function changeKind(ws: Workspace, objectId: string, to: BoxKind): Workspace {
  if (kindChangeProblem(ws, objectId, to) !== undefined) return ws
  const object = objectById(ws, objectId)!
  const changed = changedKind(object, to)
  let after: Workspace = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? changed : o)) } }
  after = { ...after, views: after.views.map((view) => afterMove(after, view, undefined)) }
  const home = object.parent === undefined ? findView(after, ROOT_VIEW_ID) : findViewInside(after, object.parent)
  for (const id of [home?.id, findViewInside(after, objectId)?.id]) if (id !== undefined) after = syncView(after, id)
  return keptSteps(keptAttached(after))
}

/** Room the frame of a group takes around its cards: at the sides, above them for its name, under them. */
export const GROUP_FRAME = { side: 14, top: 40, bottom: 14 }

/**
 * Whether no card comes into the frame of a group it is not in, nor closer to it than
 * `CARD_GAP`, when some cards of a view go to other places or sizes (`changed`: a drag, several
 * cards dragged together, a resize). A frame is drawn around its cards (`GROUP_FRAME`), so it
 * can run over a card outside it while every card keeps its gap to every other. Either way it
 * can come to: a card of the frame moves out, or a card outside moves in. A card that stood in a
 * frame before may stay there (frames can be made around cards that do not stand side by side),
 * so the cards of that frame still move.
 */
export function groupFramesStayClear(view: View, changed: Readonly<Record<string, Point & Partial<Size>>>, notes: ReadonlySet<string> = new Set()): boolean {
  if (!view.groups?.length) return true
  const around = framesAround(view.groups)
  const now = new Framed(view, changed, notes, around)
  const come = comeIntoFrames(new Framed(view, {}, notes, around), now, () => Object.keys(changed).flatMap((id) => now.card(id) ?? []))
  return view.groups.every((group) => come(group.id).length === 0)
}

/**
 * What `groupFramesStayClear` asks of one card at many places, as a drag looks for a free one. Of the
 * frames only those around the card go with it, and of the cards only it: going over all of both for
 * each place, a drag on a diagram with many frames took seconds a step (#119).
 */
export function groupsKeptClear(view: View, objectId: string, notes: ReadonlySet<string> = new Set()): KeptClear[] {
  const groups = view.groups ?? []
  if (groups.length === 0 || !isPlaced(view, objectId)) return []
  const framed = new Framed(view, {}, notes, framesAround(groups))
  const [cards, { frames, around }] = [framed.cards(), framed]
  const mine = around(objectId)
  const size = cardSize(view, objectId)
  // The frames it may not come into: those it stood clear of. A note stuck on a card may lie in any.
  const own = cards.find((card) => card.id === objectId)
  const closed = own ? [...frames].flatMap(([group, frame]) => (mine.has(group) || !apart(own, own, frame, frame) ? [] : [sidesOf(frame)])) : []
  const moving = groups.filter((group) => mine.has(group.id))
  // What stands in each of the frames around it, but for the card and those frames: as far as it reaches.
  const held = new Map(
    moving.map((group) => {
      const own = cardsOfGroup(view, group, notes)
      const inner = groups.flatMap((g) => (g.parent === group.id && !mine.has(g.id) ? (frames.get(g.id) ?? []) : []))
      return [group, { still: outermost([...own.flatMap((id) => (id === objectId ? [] : cardBox(view, id, {}))), ...inner]), holds: own.includes(objectId) }]
    }),
  )
  const framesWith = (at: Point) =>
    framesOf(moving, (group) => {
      const { still, holds } = held.get(group)!
      return holds ? [...still, { x: at.x, y: at.y, ...size }] : still
    })
  return [
    { sides: cardSides(size), others: closed },
    // The cards none of those frames may come over: not its own, nor one that stood in its way before.
    ...moving.flatMap(({ id }) => {
      const was = frames.get(id)
      if (!was) return []
      const others = cards.filter((card) => !around(card.id).has(id) && apart(card, card, was, was)).map(sidesOf)
      return [{ sides: (at: Point) => sidesOf(framesWith(at).get(id)!), others }]
    }),
  ]
}

/** Those of some boxes that reach furthest to each side: a frame around them is one around all. */
function outermost<Box extends Point & Size>(boxes: readonly Box[]): Box[] {
  if (boxes.length <= 4) return [...boxes]
  const furthest = (reach: (box: Box) => number) => boxes.reduce((most, box) => (reach(box) > reach(most) ? box : most))
  return [furthest((b) => -b.x), furthest((b) => -b.y), furthest((b) => b.x + b.width), furthest((b) => b.y + b.height)]
}

/** The cards that take room in the frame of a group itself. */
const cardsOfGroup = (view: View, group: ViewGroup, notes: ReadonlySet<string>): string[] => group.members.filter((id) => isPlaced(view, id) && !notes.has(id))

/** Where a card of a view is, and how large: where `changed` puts it, else where it stands. */
function cardBox(view: View, id: string, changed: Readonly<Record<string, Point & Partial<Size>>>): Point & Size {
  const size = cardSize(view, id)
  const to = Object.hasOwn(changed, id) ? changed[id]! : undefined
  const at = to ?? view.positions[id]!
  return { x: at.x, y: at.y, width: to?.width ?? size.width, height: to?.height ?? size.height }
}

/**
 * The frame of each group of a view, by its id: around its cards and the frames that stand in
 * it (J79), with `GROUP_FRAME` at its sides, so an outer frame has room for its name above the
 * frames inside it. With `changed`, where the cards are then (a drag, a resize). `notes`
 * (`stickyNotes`) take no room in it, saved in it or not (J69). A group with nothing placed in it
 * has none.
 */
export function frameBoxes(
  view: View,
  changed: Readonly<Record<string, Point & Partial<Size>>> = {},
  notes: ReadonlySet<string> = new Set(),
): Map<string, Point & Size> {
  return framesOf(view.groups ?? [], (group) => cardsOfGroup(view, group, notes).map((id) => cardBox(view, id, changed)))
}

/** The frame of each of some groups, around what it holds itself (`inIt`) and the frames of those of them that stand in it. */
function framesOf(groups: readonly ViewGroup[], inIt: (group: ViewGroup) => readonly (Point & Size)[]): Map<string, Point & Size> {
  const inside = new Map<string, ViewGroup[]>()
  for (const group of groups) if (group.parent !== undefined) listed(inside, group.parent, group)
  const boxes = new Map<string, Point & Size>()
  const seen = new Set<string>()
  const frameOf = (group: ViewGroup): (Point & Size) | undefined => {
    if (boxes.has(group.id)) return boxes.get(group.id)
    // A saved frame inside itself (refused by `validateWorkspace`) ends here, not in a loop.
    if (seen.has(group.id)) return undefined
    seen.add(group.id)
    const box = frameAround([...inIt(group), ...(inside.get(group.id) ?? []).flatMap((g) => frameOf(g) ?? [])])
    if (box) boxes.set(group.id, box)
    return box
  }
  for (const group of groups) frameOf(group)
  return boxes
}

/** The frame of a group around its cards and the frames in it, with `GROUP_FRAME` at its sides; none around nothing. */
function frameAround(inside: readonly (Point & Size)[]): (Point & Size) | undefined {
  if (inside.length === 0) return undefined
  const x = Math.min(...inside.map((b) => b.x)) - GROUP_FRAME.side
  const y = Math.min(...inside.map((b) => b.y)) - GROUP_FRAME.top
  const right = Math.max(...inside.map((b) => b.x + b.width)) + GROUP_FRAME.side
  const bottom = Math.max(...inside.map((b) => b.y + b.height)) + GROUP_FRAME.bottom
  return { x, y, width: right - x, height: bottom - y }
}

/** One more in the list a map has under a key. */
function listed<Value>(lists: Map<string, Value[]>, key: string, value: Value): void {
  const list = lists.get(key)
  if (list) list.push(value)
  else lists.set(key, [value])
}

/** The ids of a frame and of every frame that stands in it, at any depth. */
export function framesWithin(groups: readonly ViewGroup[], id: string): Set<string> {
  const found = new Set([id])
  for (let more = true; more; ) {
    more = false
    for (const group of groups) {
      if (group.parent !== undefined && found.has(group.parent) && !found.has(group.id)) {
        found.add(group.id)
        more = true
      }
    }
  }
  return found
}

/** The cards in a frame: its own and those of the frames in it, at any depth. */
export function cardsWithin(groups: readonly ViewGroup[], id: string): string[] {
  const frames = framesWithin(groups, id)
  return groups.filter((group) => frames.has(group.id)).flatMap((group) => group.members)
}

/** The ids of the frames a card stands in, at any depth. */
type FramesAround = (id: string) => ReadonlySet<string>

/** `framesAround` of the lists of groups asked for last, the newest first: most changes leave a view the list it has. A history holds many, so not for each (as in objectById.ts). */
const aroundIn: { groups: readonly ViewGroup[]; around: FramesAround }[] = []

/** `cardsWithin` asked from the card, for the cards that are asked about only. */
function framesAround(groups: readonly ViewGroup[]): FramesAround {
  const known = aroundIn.find((one) => one.groups === groups)
  if (known) return known.around
  const around = framesAroundIn(groups)
  aroundIn.unshift({ groups, around })
  aroundIn.length = Math.min(aroundIn.length, 4)
  return around
}

function framesAroundIn(groups: readonly ViewGroup[]): FramesAround {
  const own = new Map<string, string[]>()
  const above = new Map<string, string[]>()
  for (const group of groups) {
    for (const id of group.members) listed(own, id, group.id)
    if (group.parent !== undefined) listed(above, group.id, group.parent)
  }
  const found = new Map<string, Set<string>>()
  return (id) => {
    const known = found.get(id)
    if (known) return known
    const around = new Set(own.get(id))
    // What is added while it is gone through is gone through too.
    for (const frame of around) for (const outer of above.get(frame) ?? []) around.add(outer)
    found.set(id, around)
    return around
  }
}

/** A card of a view, where it is and how large. */
type PlacedCard = Point & Size & { id: string }

/** The cards of a view that are in the way of others and of frames, in its order: a note stuck on a card may lie over both. */
function cardsInTheWay(view: View, changed: Readonly<Record<string, Point & Partial<Size>>>): PlacedCard[] {
  return Object.keys(view.positions)
    .filter((id) => stuckTo(view, id) === undefined)
    .map((id) => ({ id, ...cardBox(view, id, changed) }))
}

/**
 * Where the cards and the frames of a view are, with those of `changed` where it puts them: the
 * cards in the way of others gone through once they are asked for. `around`: its groups'
 * `framesAround`; `frames`: its frames, where they are known.
 */
class Framed {
  private inTheWay: PlacedCard[] | undefined
  private at: Map<string, number> | undefined

  constructor(
    public view: View,
    private readonly changed: Readonly<Record<string, Point & Partial<Size>>>,
    private readonly notes: ReadonlySet<string>,
    readonly around: FramesAround,
    public frames = frameBoxes(view, changed, notes),
  ) {}

  cards(): readonly PlacedCard[] {
    return (this.inTheWay ??= cardsInTheWay(this.view, this.changed))
  }

  /** One of those cards, if this is one. */
  card(id: string): PlacedCard | undefined {
    return isPlaced(this.view, id) && stuckTo(this.view, id) === undefined ? { id, ...cardBox(this.view, id, this.changed) } : undefined
  }

  /** Whether one of some cards stands in a frame: no other can make one another. */
  isFramed(ids: readonly string[]): boolean {
    return ids.some((id) => this.around(id).size > 0)
  }

  /** Said once cards of the view went elsewhere on it, its places changed in place (`movedOut`). */
  moved(ids: readonly string[]): void {
    const cards = this.inTheWay
    if (cards) {
      this.at ??= new Map(cards.map((card, at) => [card.id, at]))
      for (const id of ids) {
        const at = this.at.get(id)
        if (at !== undefined) cards[at] = this.card(id)!
      }
    }
    if (this.isFramed(ids)) this.frames = frameBoxes(this.view, this.changed, this.notes)
  }
}

const sameBox = (a: Point & Size, b: Point & Size): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** The cards of a view a change put elsewhere, in the view's order, and those it took off it. */
interface Elsewhere {
  cards: readonly string[]
  gone: readonly string[]
}

/**
 * The cards that are not where they stood on a view before, of another size, new or stuck on one or
 * no more. A place nobody changed is the same object: a look at each card, and nothing made for it.
 */
function elsewhere(was: View, is: View): Elsewhere {
  const [places, stood] = [is.positions, was.positions]
  const [sizes, attached] = [was.sizes !== is.sizes, was.attached !== is.attached]
  if (places === stood && !sizes && !attached) return { cards: [], gone: [] }
  const cards: string[] = []
  let both = 0
  for (const id of Object.keys(places)) {
    const [from, to] = [stood[id], places[id]!]
    const there = from === to || isPlaced(was, id)
    if (there) both++
    if (!there || (from !== to && (from!.x !== to.x || from!.y !== to.y))) cards.push(id)
    else if (attached && stuckTo(was, id) !== stuckTo(is, id)) cards.push(id)
    else if (sizes && !sameBox({ ...to, ...cardSize(was, id) }, { ...to, ...cardSize(is, id) })) cards.push(id)
  }
  const before = Object.keys(stood)
  return { cards, gone: both === before.length ? [] : before.filter((id) => !isPlaced(is, id)) }
}

/** The cards in the way of a frame they do not stand in (at any depth) that were not in its way before, in the view's order. */
type ComeInto = (group: string, frame?: Point & Size, among?: readonly PlacedCard[]) => PlacedCard[]

/**
 * `ComeInto` for a view as it is `now`, as it `was` before a change, if it was there. A frame that
 * is where it was can only have got a card that is elsewhere, or that left the frame (`changed`:
 * these, and others if need be, in the view's order): most changes are to one card and to the frames
 * around it, and every frame against every card made each of them slow (#119). `frame`: were the
 * group's frame that one; `among`: of these cards only.
 */
function comeIntoFrames(was: Framed | undefined, now: Framed, changed: () => readonly PlacedCard[]): ComeInto {
  return (group, tried, among) => {
    const frame = tried ?? now.frames.get(group)
    if (!frame) return []
    const old = was?.frames.get(group)
    return (among ?? (old && sameBox(old, frame) ? changed() : now.cards())).filter((card) => {
      if (apart(card, card, frame, frame) || now.around(card.id).has(group)) return false
      const before = old && was!.card(card.id)
      return !(before && !apart(before, before, old, old) && !was!.around(card.id).has(group))
    })
  }
}

/** The cards of a view that are in fewer frames than they were before. */
function outOfAFrame(was: Framed, now: Framed): string[] {
  if (was.around === now.around) return []
  return Object.keys(now.view.positions).filter((id) => {
    const around = now.around(id)
    for (const group of was.around(id)) if (!around.has(group)) return true
    return false
  })
}

/** A view with these groups; without the key when there are none. */
function withGroups(view: View, groups: ViewGroup[]): View {
  const { groups: _old, ...rest } = view
  return groups.length > 0 ? { ...rest, groups } : rest
}

/** Groups without some cards; a group left with neither a card nor a frame is gone (`pruned`). */
function without(groups: readonly ViewGroup[], cards: ReadonlySet<string>): ViewGroup[] {
  return pruned(
    groups.map((group) => {
      const members = group.members.filter((id) => !cards.has(id))
      return members.length === group.members.length ? group : { ...group, members }
    }),
  )
}

/**
 * Groups without those that hold nothing: no card and no frame. A frame that goes can leave the
 * frame around it empty, which then goes too. What stays is the same object as before.
 */
function pruned(groups: readonly ViewGroup[]): ViewGroup[] {
  let left = [...groups]
  for (;;) {
    const holding = new Set(left.map((group) => group.parent))
    const empty = left.filter((group) => group.members.length === 0 && !holding.has(group.id))
    if (empty.length === 0) return left
    left = left.filter((group) => !empty.includes(group))
  }
}

/**
 * The cards of a view that can stand in a frame there: on the view inside a box the cards inside
 * that box (what stands outside its frame is not this view's to group), else every card of it.
 * No sticky note (J69): it makes no frame larger.
 */
export function groupable(ws: Workspace, viewId: string, objectIds: readonly string[]): string[] {
  const view = findView(ws, viewId)
  if (!view) return []
  const notes = stickyNotes(ws)
  return [...new Set(objectIds)].filter((id) => isPlaced(view, id) && !notes.has(id) && (view.scope === undefined || holds(ws, view, id)))
}

/** How a frame is coloured (J86). `colour` `''` takes its colour off; left out, colour or opacity stays. */
export interface FrameLook {
  colour?: LineColour | ''
  opacity?: number
}

/** An opacity as kept: a whole number from 0 to 100; none for what is no number. */
function frameOpacity(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : undefined
}

/**
 * Put cards of a view in a frame with a name. With the name of a frame the view has, they join
 * it; else the frame is new. A card stands in one frame at most: it leaves the one it was in.
 * Only cards that can be grouped there (`groupable`).
 */
export function groupCards(
  ws: Workspace,
  viewId: string,
  objectIds: readonly string[],
  name: string,
  type?: string,
  style?: GroupStyle,
  look: FrameLook = {},
): Workspace {
  const view = findView(ws, viewId)
  const trimmed = name.trim()
  const cards = groupable(ws, viewId, objectIds)
  if (!view || trimmed === '' || cards.length === 0) return ws
  const old = view.groups ?? []
  const joined = old.find((group) => group.name === trimmed)
  if (joined) {
    // Joining a frame that is there: the cards leave theirs for it.
    const moved = old.map((group) =>
      group === joined
        ? { ...group, members: [...group.members, ...cards.filter((id) => !group.members.includes(id))] }
        : group.members.some((id) => cards.includes(id))
          ? { ...group, members: group.members.filter((id) => !cards.includes(id)) }
          : group,
    )
    const groups = pruned(moved)
    if (JSON.stringify(groups) === JSON.stringify(old)) return ws
    return { ...ws, views: replaceView(ws, withGroups(view, groups)) }
  }
  // A new frame. A frame all of whose cards are grouped (at any depth) comes into it whole,
  // with the frames in it (J79); any other card leaves its frame for the new one.
  const chosen = new Set(cards)
  const around = framesAround(old)
  const [holding, torn, home] = [new Set<string>(), new Set<string>(), new Map<string, string>()]
  for (const group of old) {
    for (const id of group.members) {
      if (!home.has(id)) home.set(id, group.id)
      for (const frame of around(id)) (chosen.has(id) ? holding : torn).add(frame)
    }
  }
  const whole = new Set([...holding].filter((id) => !torn.has(id)))
  const wrapped = old.filter((group) => whole.has(group.id) && !(group.parent !== undefined && whole.has(group.parent)))
  const loose = cards.filter((id) => ![...around(id)].some((frame) => whole.has(frame)))
  // Around frames that stood in the same frame, with cards of that frame or none: it stands
  // there too (a VPC made around two subnets of a region stays in the region). A card alone
  // takes the new frame nowhere: it leaves its own, as ever.
  const homes = new Set([...wrapped.map((group) => group.parent), ...loose.map((id) => home.get(id))])
  const parent = wrapped.length > 0 && homes.size === 1 ? [...homes][0] : undefined
  const numbers = old.map((group) => Number(/^g(\d+)$/.exec(group.id)?.[1] ?? 0))
  const id = `g${Math.max(0, ...numbers) + 1}`
  const said = type?.trim()
  const group: ViewGroup = {
    id,
    name: trimmed,
    ...(said && { type: said }),
    ...(isGroupStyle(style) && { style }),
    ...(parent !== undefined && { parent }),
    ...(isLineColour(look.colour) && { colour: look.colour }),
    ...(frameOpacity(look.opacity) !== undefined && { opacity: frameOpacity(look.opacity) }),
    members: loose,
  }
  const moved = old.map((g) =>
    wrapped.includes(g)
      ? { ...g, parent: id }
      : g.members.some((member) => loose.includes(member))
        ? { ...g, members: g.members.filter((member) => !loose.includes(member)) }
        : g,
  )
  // In the order the view had them, a new one last.
  return { ...ws, views: replaceView(ws, withGroups(view, pruned([...moved, group]))) }
}

/** Take cards out of the frames they stand in on a view. A frame goes with its last card. */
export function ungroupCards(ws: Workspace, viewId: string, objectIds: readonly string[]): Workspace {
  const view = findView(ws, viewId)
  const old = view?.groups ?? []
  const groups = without(old, new Set(objectIds))
  if (!view || groups.every((group, i) => group === old[i]) && groups.length === old.length) return ws
  return { ...ws, views: replaceView(ws, withGroups(view, groups)) }
}

/**
 * Give a frame another name and say what it is; `type` empty: say it no longer. `style` draws it
 * as a cloud's frame, `''` as the plain one; left out, it keeps its style (as a change saved
 * before frames had styles does). `parent` puts it in another frame of the view (J79), `''` in
 * none; left out, it stays where it stands. Never in itself or in a frame inside it.
 */
export function editGroup(
  ws: Workspace,
  viewId: string,
  groupId: string,
  name: string,
  type: string,
  style?: GroupStyle | '',
  parent?: string,
  look: FrameLook = {},
): Workspace {
  const view = findView(ws, viewId)
  const group = view?.groups?.find((g) => g.id === groupId)
  const trimmed = name.trim()
  const said = type.trim()
  if (!view || !group || trimmed === '') return ws
  const drawn = style === undefined ? group.style : isGroupStyle(style) ? style : undefined
  const within = parent === undefined || parent === '' ? undefined : parent
  if (within !== undefined && (!view.groups!.some((g) => g.id === within) || framesWithin(view.groups!, group.id).has(within))) return ws
  const standsIn = parent === undefined ? group.parent : within
  const colour = look.colour === undefined ? group.colour : isLineColour(look.colour) ? look.colour : undefined
  const opacity = frameOpacity(look.opacity) ?? group.opacity
  if (
    trimmed === group.name &&
    said === (group.type ?? '') &&
    drawn === group.style &&
    standsIn === group.parent &&
    colour === group.colour &&
    opacity === group.opacity
  ) {
    return ws
  }
  const { type: _old, style: _style, parent: _parent, colour: _colour, opacity: _opacity, members, ...rest } = group
  const edited: ViewGroup = {
    ...rest,
    name: trimmed,
    ...(said && { type: said }),
    ...(drawn && { style: drawn }),
    ...(standsIn !== undefined && { parent: standsIn }),
    ...(colour && { colour }),
    ...(opacity !== undefined && { opacity }),
    members,
  }
  // A frame it leaves may hold nothing then: it goes.
  return { ...ws, views: replaceView(ws, withGroups(view, pruned(view.groups!.map((g) => (g === group ? edited : g))))) }
}

/**
 * Take a frame away. Its cards stay where they stand; when it stood in another frame, its cards
 * and the frames in it are that frame's now (J79), else they stand in none.
 */
export function removeGroup(ws: Workspace, viewId: string, groupId: string): Workspace {
  const view = findView(ws, viewId)
  const gone = view?.groups?.find((g) => g.id === groupId)
  if (!view || !gone) return ws
  const groups = view.groups!.flatMap((g): ViewGroup[] => {
    if (g === gone) return []
    if (g.id === gone.parent) return [{ ...g, members: [...g.members, ...gone.members] }]
    if (g.parent !== gone.id) return [g]
    const { parent: _parent, ...rest } = g
    return [gone.parent === undefined ? rest : { ...rest, parent: gone.parent }]
  })
  return { ...ws, views: replaceView(ws, withGroups(view, pruned(groups))) }
}

/** Room the frame of a diagram's object takes around its cards, and the gap to a card outside it. */
export const FRAME = { side: 40, top: 72, bottom: 40, gap: 60 }

/** From one card around an opened box to the next in its row (`withNeighbours`). */
const NEIGHBOUR_STEP = 320
/** The fewest cards a row around an opened box holds before it wraps, however narrow the frame. */
const NEIGHBOURS_A_ROW = 3

/**
 * The view inside an object also shows what that object itself and its parts, at any depth, are
 * connected to, outside the object's frame: who points at them in a row above its cards, what
 * they point at in a row below, each row wrapped at the frame's width (three a row at the
 * least) into rows further out. Each as the card that stands for it there (`outsideCard`): a
 * part of another box as that box. They are put there once; after that they stay where they are
 * moved. A neighbour the view may not show (what the object stands inside) is left out, and so
 * is one that a card on the view stands for already: itself, or a box between it and its card
 * (views saved before 2026-11-30 show a container of another system as itself).
 */
function withNeighbours(ws: Workspace, view: View): Workspace {
  const scope = view.scope
  if (scope === undefined) return ws
  // Inside a deployment node also what is deployed in it or in a node inside it (J83).
  const deployment = isDeploymentNode(objectById(ws, scope))
  const isIn = (chain: readonly ModelObject[]) => chain.some((object) => object.id === scope)
  const inside = (id: string) => chainsFor(ws, view, id).some(isIn)
  const above: string[] = []
  const below: string[] = []
  // Every card outside the frame a connection of a part brings, whether it is there already or not.
  const wanted = new Set<string>()
  // The card that stands for an end inside the box: the end, or a box of it that is placed; the box itself.
  const ownCard = (id: string) => chainsFor(ws, view, id).find(isIn)?.find((object) => object.id === scope || isPlaced(view, object.id))?.id ?? scope
  for (const connection of ws.model.connections) {
    const [end, other, row] = inside(connection.to)
      ? [connection.to, connection.from, above]
      : inside(connection.from)
        ? [connection.from, connection.to, below]
        : []
    if (end === undefined || other === undefined || row === undefined) continue
    // On a node's diagram a box made of parts that is deployed nowhere itself (a software system
    // of containers) brings no neighbour: its parts stand where they run (J83).
    if (deployment && ws.model.objects.some((o) => o.parent === other) && instancesOf(ws, other) === undefined) continue
    // An infrastructure node inside the box that is not on this view brings nothing (J82).
    if (!reachesCard(ws, end, ownCard(end))) continue
    // Each instance of the other end in this environment that runs outside the frame (J91).
    for (const chain of chainsFor(ws, view, other)) {
      if (isIn(chain)) continue
      const shown = outsideCard(ws, view, chain)
      if (shown === undefined) continue
      const upTo = chain.slice(0, chain.findIndex((object) => object.id === shown) + 1)
      // Nor one outside: neither itself nor the box that would stand for it comes (J82), and no
      // deployment node comes around a structure diagram; around a deployment node's diagram the
      // node an infrastructure node stands in stands for it (J83).
      if (deployment ? !reachesCard(ws, other, shown) : upTo.some((o) => isInfrastructureNode(o) || isDeploymentNode(o))) continue
      // A port stands for nothing: it is on its box, the card that stands there (J109).
      const standing = upTo.find((object) => isPlaced(view, object.id) && !isPort(object))
      // A card the view leaves off it never brings again (J94).
      if (!standing && view.leftOff?.includes(shown)) continue
      wanted.add(standing?.id ?? shown)
      if (standing) continue
      if (!above.includes(shown) && !below.includes(shown)) row.push(shown)
    }
  }
  // What the view put there itself and nothing brings any more goes (a card put there by hand stays).
  const stale = new Set((view.around ?? []).filter((id) => !wanted.has(id) && isPlaced(view, id) && !holds(ws, view, id)))
  if (above.length === 0 && below.length === 0 && stale.size === 0) return ws
  const kept = new Set(view.connections.filter((id) => {
    const c = ws.model.connections.find((connection) => connection.id === id)
    return c !== undefined && !stale.has(c.from) && !stale.has(c.to)
  }))
  const cleaned = stale.size > 0 ? withoutCards(view, stale, kept) : view
  if (above.length === 0 && below.length === 0) return { ...ws, views: replaceView(ws, cleaned) }
  // The cards of the object itself; with none yet, the place the first one will take.
  // The ports on the frame stand on it, not in it (J109).
  const own = Object.keys(view.positions).filter((id) => inside(id) && !onFrame(view, objectById(ws, id)))
  const boxes = own.length > 0 ? own.map((id) => ({ ...view.positions[id]!, ...cardSize(view, id) })) : [{ ...gridSlot(0), ...CARD }]
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y)) - FRAME.top - FRAME.gap - CARD.height
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + FRAME.bottom + FRAME.gap
  // A row wraps at the frame's width (#66), but never holds fewer than three: one long row made
  // the opened view too wide to read shown whole, a tower over a small frame too tall.
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + FRAME.side
  const columns = Math.max(NEIGHBOURS_A_ROW, Math.floor((right - left - CARD.width) / NEIGHBOUR_STEP) + 1)
  /** How many rows a row of these many takes, wrapped. */
  const lines = (count: number) => Math.max(1, Math.ceil(count / columns))
  const further = CARD.height + FRAME.gap
  let synced = cleaned
  // With the box around drawn as a boundary (J96) its other parts come first in a row, next to the
  // frame, and every other card where the boundary does not run over it.
  const enclosing = enclosingSwitch(ws, view.id)
  const sibling = (id: string) => enclosing?.shown === true && ancestors(ws, id).slice(1).some((o) => o.id === enclosing.box.id)
  const clear = (onView: View, id: string, at: Point) => {
    if (!enclosing?.shown) return true
    const before = inTheEnclosingsWay({ ...ws, views: replaceView(ws, onView) }, onView, {})
    const trial = place(onView, id, at)
    return [...inTheEnclosingsWay({ ...ws, views: replaceView(ws, trial) }, trial, {})].every((card) => before.has(card))
  }
  // The other parts in the rows next to the frame, inside the boundary; the rest in rows beyond it.
  const shown = enclosing?.shown === true
  const others = (ids: string[]) => ids.filter((id) => !sibling(id))
  // Each row as the nearest line to the frame and the way its further lines go: up above it, down below it.
  const [siblingsAbove, siblingsBelow] = [above.filter(sibling), below.filter(sibling)]
  const rows: (readonly [string[], number, -1 | 1])[] = shown
    ? [
        [siblingsAbove, top, -1],
        [siblingsBelow, bottom, 1],
        [others(above), (siblingsAbove.length > 0 ? top - (lines(siblingsAbove.length) - 1) * further : top + further) - ENCLOSING_FRAME.top - FRAME.gap - CARD.height, -1],
        [others(below), (siblingsBelow.length > 0 ? bottom + (lines(siblingsBelow.length) - 1) * further + CARD.height : bottom - FRAME.gap) + ENCLOSING_FRAME.bottom + FRAME.gap, 1],
      ]
    : [[above, top, -1], [below, bottom, 1]]
  for (const [ids, y, way] of rows) {
    for (const id of ids) {
      const wanted = (index: number) => ({ x: left + (index % columns) * NEIGHBOUR_STEP, y: y + way * Math.floor(index / columns) * further })
      let at: Point | undefined
      for (let index = 0; index < 200 && at === undefined; index++) {
        if (isFree(synced, wanted(index)) && clear(synced, id, wanted(index))) at = wanted(index)
      }
      synced = place(synced, id, at ?? firstFree(synced, wanted))
    }
  }
  const around = [...(synced.around ?? []), ...above, ...below]
  return { ...ws, views: replaceView(ws, { ...synced, around }) }
}

/** The view that looks inside an object, if it was opened before: its first view, not one that was added. */
export function findViewInside(ws: Workspace, objectId: string): View | undefined {
  return ws.views.find((v) => v.scope === objectId && v.name === undefined)
}

/** What the first view of a box is called among its views: it shows how the box is built. */
export const FIRST_VIEW_NAME = 'Structure'

/** What the first view of a deployment node is called: it is a deployment diagram (J83). */
export const DEPLOYMENT_VIEW_NAME = 'Deployment'

/** The name of a box's first view among its views: "Deployment" for a deployment node, else "Structure". */
function firstViewName(ws: Workspace, scope: string | undefined): string {
  return isDeploymentNode(objectById(ws, scope)) ? DEPLOYMENT_VIEW_NAME : FIRST_VIEW_NAME
}

/** How a tab says which drawing of an interaction its view is. */
const INTERACTION_TAB: Record<InteractionNotation, { interaction: true } | { communication: true } | { timing: true }> = {
  umlSequence: { interaction: true },
  umlCommunication: { communication: true },
  umlTiming: { timing: true },
}

/**
 * The views of the same box as a view (of the Overview, for a view of that), the first one first.
 * A flow (J13) says it is one.
 */
export function viewsOf(ws: Workspace, viewId: string): { id: string; name: string; flow?: true; context?: true; interaction?: true; communication?: true; timing?: true }[] {
  const view = findView(ws, viewId)
  if (!view) return []
  const same = ws.views.filter((v) => v.scope === view.scope)
  return [...same.filter((v) => v.name === undefined), ...same.filter((v) => v.name !== undefined)].map((v) => ({
    id: v.id,
    // A System Context view (J95) is called after its box, as its title is.
    name: v.context !== undefined ? viewTitle(ws, v.id) : (v.name ?? firstViewName(ws, v.scope)),
    ...(v.flow && { flow: true as const }),
    ...(v.context !== undefined && { context: true as const }),
    // A view of an interaction: a sequence diagram (J107), a communication diagram (J112) or a timing diagram (J115).
    ...(v.interaction !== undefined && INTERACTION_TAB[interactionNotation(v)!]),
  }))
}

/**
 * One more view of the box a view is about, under a name. It starts with what that view shows
 * (`copy`: its cards where they stand, their sizes, its connections) or empty. Nothing comes onto
 * an added view by itself (see `syncView`): it shows what is put on it.
 */
export function addView(ws: Workspace, likeViewId: string, name: string, copy: boolean): Workspace {
  const like = findView(ws, likeViewId)
  const trimmed = name.trim()
  if (!like || trimmed === '') return ws
  const view: View = {
    id: nextViewId(ws),
    name: trimmed,
    ...(like.scope !== undefined && { scope: like.scope }),
    positions: copy ? structuredClone(like.positions) : {},
    connections: copy ? [...like.connections] : [],
    ...(copy && like.sizes && { sizes: structuredClone(like.sizes) }),
    ...(copy && like.groups && { groups: structuredClone(like.groups) }),
    ...(copy && like.attached && { attached: { ...like.attached } }),
    ...(copy && like.notation && { notation: like.notation }),
  }
  return { ...ws, views: [...ws.views, view] }
}

/** The id of a view to add: past every number a view has or had while a higher one is still there, so ids are not reused. */
function nextViewId(ws: Workspace): string {
  const numbers = ws.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0))
  return `view-${Math.max(0, ...numbers) + 1}`
}

/**
 * Give a view that was added another name. The first view of a box has none to change, nor has a
 * System Context view (J95): it is named after its box.
 */
export function renameView(ws: Workspace, viewId: string, name: string): Workspace {
  const view = findView(ws, viewId)
  const trimmed = name.trim()
  if (!view || view.name === undefined || view.context !== undefined || trimmed === '' || trimmed === view.name) return ws
  return { ...ws, views: replaceView(ws, { ...view, name: trimmed }) }
}

/** Take away a view that was added. The objects on it stay in the model and on the other views. */
export function removeView(ws: Workspace, viewId: string): Workspace {
  const view = findView(ws, viewId)
  if (!view || view.name === undefined) return ws
  return { ...ws, views: ws.views.filter((v) => v !== view) }
}

// The System Context diagram (J95, c4model.com/diagrams/system-context): one software system in
// the middle, the people and software systems directly connected to it around it. Here: an
// added view of the Overview, focused on one box that stands there, which fills itself.

/** What a System Context view is called: its tab and title say it after its box (`viewTitle`). */
export const CONTEXT_VIEW_NAME = 'System Context'

/** Whether a box can have a System Context view: one that stands on the Overview by itself. */
export function contextable(object: ModelObject | undefined): object is ModelObject {
  return object !== undefined && object.parent === undefined && !isInfrastructureNode(object) && !isDeploymentNode(object) && !isStickyNote(object)
}

/** A box's System Context view (J95), when it has one. */
export function contextViewOf(ws: Workspace, objectId: string): View | undefined {
  return ws.views.find((v) => v.context === objectId)
}

/**
 * Make the System Context view of a box that stands on the Overview (J95): an added view of the
 * Overview, filled by itself (`syncView`). A box has one: when it has it already, nothing changes.
 */
export function addContextView(ws: Workspace, objectId: string): Workspace {
  if (!contextable(objectById(ws, objectId)) || contextViewOf(ws, objectId)) return ws
  // A System Context view is C4's own diagram: it starts in C4, whatever the views around it are drawn in.
  const view: View = { id: nextViewId(ws), name: CONTEXT_VIEW_NAME, context: objectId, positions: {}, connections: [], notation: 'c4' }
  return syncView({ ...ws, views: [...ws.views, view] }, view.id)
}

/** Where the box of a System Context view stands the first time: the middle of its diagram. */
const CONTEXT_MIDDLE: Point = { x: 680, y: 260 }

/**
 * A System Context view brought up to date (J95): its box, and around it every box that stands
 * on the Overview for the other end of a connection of the box or of its parts: who points at it
 * in a row above, what it points at in a row below. As on the Overview, no infrastructure or
 * deployment node comes, nor a box for one. A card the view put there itself goes again when
 * nothing brings it any more (`around`); a card put there by hand stays.
 */
function withContext(ws: Workspace, view: View): Workspace {
  const focus = objectById(ws, view.context)
  if (!focus) return ws
  const inside = (id: string) => ancestors(ws, id).some((o) => o.id === focus.id)
  const above: string[] = []
  const below: string[] = []
  const wanted = new Set<string>([focus.id])
  for (const connection of ws.model.connections) {
    const [end, other, row] =
      inside(connection.to) && !inside(connection.from)
        ? [connection.to, connection.from, above]
        : inside(connection.from) && !inside(connection.to)
          ? [connection.from, connection.to, below]
          : []
    if (end === undefined || other === undefined || row === undefined || !reachesCard(ws, end, focus.id)) continue
    const chain = ancestors(ws, other)
    if (chain.length === 0 || chain.some((o) => isInfrastructureNode(o) || isDeploymentNode(o))) continue
    const standing = chain.find((o) => isPlaced(view, o.id))
    const top = chain.at(-1)!.id
    // A card the view leaves off it never brings again (J94).
    if (!standing && view.leftOff?.includes(top)) continue
    wanted.add(standing?.id ?? top)
    if (!standing && !above.includes(top) && !below.includes(top)) row.push(top)
  }
  const stale = new Set((view.around ?? []).filter((id) => !wanted.has(id) && isPlaced(view, id)))
  if (above.length === 0 && below.length === 0 && stale.size === 0 && isPlaced(view, focus.id)) return ws
  const kept = new Set(view.connections.filter((id) => {
    const c = ws.model.connections.find((connection) => connection.id === id)
    return c !== undefined && !stale.has(c.from) && !stale.has(c.to)
  }))
  let synced = stale.size > 0 ? withoutCards(view, stale, kept) : view
  if (!isPlaced(synced, focus.id)) synced = place(synced, focus.id, firstFree(synced, (i) => ({ x: CONTEXT_MIDDLE.x + i * 320, y: CONTEXT_MIDDLE.y })))
  const middle = synced.positions[focus.id]!
  // Each row centred over and under the box: straight above it first, then to either side.
  const along = (index: number) => Math.ceil(index / 2) * 320 * (index % 2 === 1 ? 1 : -1)
  for (const [ids, y] of [[above, middle.y - CARD.height - 140], [below, middle.y + cardSize(synced, focus.id).height + 140]] as const) {
    for (const id of ids) synced = place(synced, id, firstFree(synced, (index) => ({ x: middle.x + along(index), y })))
  }
  const around = [...(synced.around ?? []), ...above, ...below]
  return { ...ws, views: replaceView(ws, { ...synced, ...(around.length > 0 && { around }) }) }
}

// The boundary of the box around the opened one (J96, the book's Fig 5-4): on a Component
// diagram the container is drawn as its frame inside the dashed boundary of its software system,
// with the system's other containers inside that boundary and everything else outside.

/** The kinds whose boundary is drawn around the view of a box inside them unless switched off: C4's. */
const ENCLOSING_KINDS: readonly ElementKind[] = ['softwareSystem', 'container', 'component']

/** Room the boundary of the box around takes beyond the frame and the cards it holds: at the sides, above for its name, under them. */
export const ENCLOSING_FRAME = { side: 24, top: 52, bottom: 24 }

/** The box around the opened box of a view, which can be drawn as a boundary: none on the Overview, for a box on it, or for deployment nodes. */
function enclosingBox(ws: Workspace, view: View | undefined): ModelObject | undefined {
  const scope = view?.scope === undefined ? undefined : objectById(ws, view.scope)
  const box = scope?.parent === undefined ? undefined : objectById(ws, scope.parent)
  return box && !isDeploymentNode(scope) && !isDeploymentNode(box) ? box : undefined
}

/**
 * Whether the view inside a box draws the box around it as a boundary (J96), and which box that
 * is; `undefined` where there is no such box. Shown unless switched off for C4's shapes, only when
 * switched on for any other.
 */
export function enclosingSwitch(ws: Workspace, viewId: string): { box: ModelObject; shown: boolean } | undefined {
  const view = findView(ws, viewId)
  const box = enclosingBox(ws, view)
  return box && { box, shown: view!.enclosing ?? ENCLOSING_KINDS.includes(box.kind) }
}

/**
 * The boundary of the box around the opened one on a view, when it is drawn (J96): the box, and
 * the cards of its other parts that it holds besides the frame (`members`, in the view's order).
 * Everything else outside the frame stands outside it.
 */
export function enclosingOf(ws: Workspace, viewId: string): { box: ModelObject; members: string[] } | undefined {
  const view = findView(ws, viewId)
  const switched = enclosingSwitch(ws, viewId)
  if (!view || !switched?.shown) return undefined
  const { box } = switched
  const members = Object.keys(view.positions).filter(
    (id) => stuckTo(view, id) === undefined && !holds(ws, view, id) && ancestors(ws, id).slice(1).some((o) => o.id === box.id),
  )
  return { box, members }
}

/** Draw the box around the opened one as a boundary on a view, or not (J96); `undefined`: as its kind says. */
export function setViewEnclosing(ws: Workspace, viewId: string, shown: boolean | undefined): Workspace {
  const view = findView(ws, viewId)
  const box = enclosingBox(ws, view)
  if (!view || !box) return ws
  const kept = shown === undefined || shown === ENCLOSING_KINDS.includes(box.kind) ? undefined : shown
  if (kept === view.enclosing) return ws
  const { enclosing: _old, ...rest } = view
  return { ...ws, views: replaceView(ws, kept === undefined ? rest : { ...rest, enclosing: kept }) }
}

/** The cards of a view that the frame of the opened box is drawn around: its own, but for notes and what stands on it. */
function cardsOfFrame(ws: Workspace, view: View): string[] {
  const notes = stickyNotes(ws)
  return Object.keys(view.positions).filter((id) => stuckTo(view, id) === undefined && !notes.has(id) && holds(ws, view, id) && !onFrame(view, objectById(ws, id)))
}

/**
 * Where the boundary of the box around is on a view (J96), with the cards where `changed` puts
 * them: around the frame of the opened box and the cards it holds (`boundaryAround`).
 */
function enclosingFrame(ws: Workspace, view: View, members: readonly string[], changed: Readonly<Record<string, Point & Partial<Size>>>): Point & Size {
  const box = (id: string) => cardBox(view, id, changed)
  return boundaryAround(cardsOfFrame(ws, view).map(box), members.map(box))
}

/**
 * The boundary around the frame of the opened box (its cards, `own`, with `FRAME`; where the first
 * card will be while it has none) and the cards it holds besides, with `ENCLOSING_FRAME` beyond them.
 */
function boundaryAround(own: readonly (Point & Size)[], members: readonly (Point & Size)[]): Point & Size {
  const cards = own.length > 0 ? own : [{ x: 40, y: 40, ...CARD }]
  const frame = {
    x: Math.min(...cards.map((b) => b.x)) - FRAME.side,
    y: Math.min(...cards.map((b) => b.y)) - FRAME.top,
    right: Math.max(...cards.map((b) => b.x + b.width)) + FRAME.side,
    bottom: Math.max(...cards.map((b) => b.y + b.height)) + FRAME.bottom,
  }
  const boxes = [frame, ...members.map((b) => ({ x: b.x, y: b.y, right: b.x + b.width, bottom: b.y + b.height }))]
  const x = Math.min(...boxes.map((b) => b.x)) - ENCLOSING_FRAME.side
  const y = Math.min(...boxes.map((b) => b.y)) - ENCLOSING_FRAME.top
  const right = Math.max(...boxes.map((b) => b.right)) + ENCLOSING_FRAME.side
  const bottom = Math.max(...boxes.map((b) => b.bottom)) + ENCLOSING_FRAME.bottom
  return { x, y, width: right - x, height: bottom - y }
}

/** The cards of a view that stand outside the boundary of the box around (J96): neither in the frame nor held by the boundary, nor stuck on another. */
function cardsAroundTheBoundary(ws: Workspace, view: View, members: readonly string[]): string[] {
  const held = new Set(members)
  return Object.keys(view.positions).filter((id) => !held.has(id) && stuckTo(view, id) === undefined && !holds(ws, view, id))
}

/** The cards in the way of the boundary of the box around (J96), with the cards where `changed` puts them: those outside it that are not clear of it. */
function inTheEnclosingsWay(ws: Workspace, view: View, changed: Readonly<Record<string, Point & Partial<Size>>>): Set<string> {
  const enclosing = enclosingOf(ws, view.id)
  if (!enclosing) return new Set()
  const frame = enclosingFrame(ws, view, enclosing.members, changed)
  return new Set(
    cardsAroundTheBoundary(ws, view, enclosing.members).filter((id) => {
      const card = cardBox(view, id, changed)
      return !apart(card, card, frame, frame)
    }),
  )
}

/**
 * Where a new card goes on a view so that the boundary of the box around (J96) runs over no card
 * it does not hold: `at` when it does not, else the first free place of the grid where it does
 * not; `at` again when there is none. `ws` has the object and the view as they are before.
 */
function clearOfEnclosing(ws: Workspace, view: View, objectId: string, at: Point, size?: Size): Point {
  if (!enclosingOf(ws, view.id)) return at
  const before = inTheEnclosingsWay(ws, view, {})
  const clear = (spot: Point) => {
    const trial = place(view, objectId, spot, size)
    return [...inTheEnclosingsWay({ ...ws, views: replaceView(ws, trial) }, trial, {})].every((id) => before.has(id))
  }
  if (clear(at)) return at
  for (let index = 0; index < 400; index++) {
    const spot = gridSlot(index)
    if (isFree(view, spot, undefined, size) && clear(spot)) return spot
  }
  return at
}

/**
 * Whether the boundary of the box around the opened one (J96) stays clear of every card it does
 * not hold when some cards go to other places or sizes (`changed`), as a frame does
 * (`groupFramesStayClear`): a card outside comes into it, or a card it holds or the frame takes it
 * over one. A card that stood in its way before may stay there.
 */
export function enclosingStaysClear(ws: Workspace, viewId: string, changed: Readonly<Record<string, Point & Partial<Size>>>): boolean {
  const view = findView(ws, viewId)
  if (!view) return true
  const before = inTheEnclosingsWay(ws, view, {})
  return [...inTheEnclosingsWay(ws, view, changed)].every((id) => before.has(id))
}

/** What `enclosingStaysClear` asks of one card at many places (`groupsKeptClear`). */
export function enclosingKeptClear(ws: Workspace, viewId: string, objectId: string): KeptClear[] {
  const view = findView(ws, viewId)
  const enclosing = enclosingOf(ws, viewId)
  if (!view || !enclosing || !isPlaced(view, objectId)) return []
  const { members } = enclosing
  const box = (id: string) => cardBox(view, id, {})
  const own = cardsOfFrame(ws, view)
  const was = enclosingFrame(ws, view, members, {})
  const clear = cardsAroundTheBoundary(ws, view, members).filter((id) => {
    const card = box(id)
    return apart(card, card, was, was)
  })
  const size = cardSize(view, objectId)
  if (clear.includes(objectId)) return [{ sides: cardSides(size), others: [sidesOf(was)] }]
  if (!own.includes(objectId) && !members.includes(objectId)) return []
  /** Those of some cards that reach furthest, and the card where it is tried if it is one of them. */
  const withIt = (ids: readonly string[]) => {
    const still = outermost(ids.filter((id) => id !== objectId).map(box))
    return ids.includes(objectId) ? (at: Point) => [...still, { x: at.x, y: at.y, ...size }] : () => still
  }
  const [ownAt, membersAt] = [withIt(own), withIt(members)]
  return [{ sides: (at) => sidesOf(boundaryAround(ownAt(at), membersAt(at))), others: clear.map((id) => sidesOf(box(id))) }]
}

/**
 * A workspace after a change (`after`, of `before`) that made a frame come over cards that do not
 * belong in it: the frame of an opened box when a part is added, placed, moved in or made larger,
 * which the editor's drag never does (`frameStaysClear` there), and the frame of a group made,
 * joined or left (J52, J79). Every card that a frame, or the boundary of the box around an opened
 * one (J96), now runs over and did not before goes out of it: to the row above it or under it, the
 * side it stood on, at the first free place from where it was, as far from it as the view puts
 * what stands around it (`withNeighbours`), and in no other frame. C4 draws a box's people and
 * neighbours around its frame, never in it, and an organisation's frame holds its own only. A card
 * the change moved itself stays where it was taken, a card that stood in the way before stays
 * too, and so does a sticky note. Nothing changes where no frame came over a card. Not for a
 * change that brings views as they were saved (`LOADS` in events.ts).
 */
export function keptClearOfFrames(before: Workspace, after: Workspace, isAsItWas = framedAsBefore(before, after)): Workspace {
  let ws = after
  let byId: Map<string, View> | undefined
  for (const [at, view] of after.views.entries()) {
    // Nearly every view stands where it stood.
    const was = before.views[at] === view ? view : (byId ??= new Map(before.views.map((one) => [one.id, one]))).get(view.id)
    if (was && isAsItWas(was, view)) continue
    if (view.flow || view.interaction || (view.scope === undefined && !view.groups?.length)) continue
    ws = clearedFrames(before, ws, view, was)
  }
  return ws
}

/**
 * What of a box is another to frames: they go around cards, whose places and sizes are the view's
 * own, and of a box they ask what it is and what it stands in. Every field is named, so that a new
 * one is decided on. Its name counts for a port of SysML (`sameToFrames`).
 */
const OF_A_BOX: Readonly<Record<keyof ModelObject, boolean>> = {
  id: true,
  kind: true,
  shape: true,
  uml: true,
  sysml: true,
  parent: true,
  name: false,
  description: false,
  technology: false,
  external: false,
  columns: false,
  inside: false,
  region: false,
  fill: false,
  icons: false,
  instances: false,
  viewEnclosing: false,
  svg: false,
  drawnText: false,
  tags: false,
  sources: false,
}

/** What of a view is another to its frames: not which lines it shows, what it leaves off or what it is drawn in. */
const OF_A_VIEW: Readonly<Record<keyof View, boolean>> = {
  id: true,
  name: true,
  scope: true,
  positions: true,
  sizes: true,
  groups: true,
  deployed: true,
  attached: true,
  flow: true,
  enclosing: true,
  interaction: true,
  connections: false,
  around: false,
  notation: false,
  leftOff: false,
  context: false,
  sysml: false,
}

const thoseOf = <T extends string>(fields: Readonly<Record<T, boolean>>) => (Object.keys(fields) as T[]).filter((field) => fields[field])
const [BOX_FIELDS, VIEW_FIELDS] = [thoseOf(OF_A_BOX), thoseOf(OF_A_VIEW)]

/** Whether a box is the same to the frames of every view. A port's name may stand beside it (`portNameBoxes`), and its box's frame goes around that too. */
const sameToFrames = (was: ModelObject, is: ModelObject): boolean => was === is || (BOX_FIELDS.every((field) => was[field] === is[field]) && (is.sysml === undefined || was.name === is.name))

/** The boxes that are others to frames after a change, that came with it or went with it. */
function othersToFrames(before: readonly ModelObject[], after: readonly ModelObject[]): Set<string> {
  const other = new Set<string>()
  if (before === after) return other
  // Those both have in one stretch from the start and one to the end are the same: most.
  let [start, had, has] = [0, before.length, after.length]
  while (start < had && start < has && before[start] === after[start]) start++
  while (had > start && has > start && before[had - 1] === after[has - 1]) [had, has] = [had - 1, has - 1]
  const were = new Map(before.slice(start, had).map((object) => [object.id, object]))
  for (const object of after.slice(start, has)) {
    const was = were.get(object.id)
    if (!was || !sameToFrames(was, object)) other.add(object.id)
    were.delete(object.id)
  }
  for (const gone of were.keys()) other.add(gone)
  return other
}

/**
 * Whether the frames of a view stand after a change as they did (`was`), so that none came over a
 * card. They are drawn by what the view says itself (`OF_A_VIEW`) and by what its cards, the box it
 * is inside and the boxes around these are (`OF_A_BOX`), and inside a deployment node by what is
 * deployed in it: where none of these is another, they stand. Most changes are none of it, and the
 * others are to one box or one view: going over the frames of every view made each change of a large
 * workspace slow, and a box renamed is no reason to go over any.
 */
function framedAsBefore(before: Workspace, after: Workspace): (was: View, view: View) => boolean {
  const other = othersToFrames(before.model.objects, after.model.objects)
  const stands = (id: string | undefined): boolean => {
    for (let at = id; at !== undefined; at = objectById(after, at)?.parent) if (other.has(at)) return false
    return true
  }
  const allStand = (view: View) => other.size === 0 || (stands(view.scope) && Object.keys(view.positions).every(stands))
  // The deployment nodes of whose views one is another: what is deployed in one may be too (`deployedIn`).
  const nodes = new Set<string>()
  for (let at = 0; at < Math.max(before.views.length, after.views.length); at++) {
    const [was, is] = [before.views[at], after.views[at]]
    if (was === is) continue
    for (const scope of [was?.scope, is?.scope]) if (scope !== undefined && isDeploymentNode(objectById(after, scope))) nodes.add(scope)
  }
  return (was, view) => {
    // Nothing is another but the views that are: no look at one that is not.
    if (was === view && other.size === 0 && nodes.size === 0) return true
    // A view of no box that is as it was stays as it is, whatever its cards are now.
    if (view.scope === undefined) return was === view || (alikeView(was, view) && allStand(view))
    if (!alikeView(was, view) || !allStand(view)) return false
    return !nodes.has(view.scope) || findViewInside(before, view.scope) === findViewInside(after, view.scope)
  }
}

/** Whether two views say the same of all that frames are drawn by, each part of them the same object or a list or record of the same: a view made anew from its parts (`withoutCards`) is alike. */
function alikeView(was: View, view: View): boolean {
  if (was === view) return true
  const alike = (one: unknown, other: unknown): boolean => {
    if (one === other) return true
    if (typeof one !== 'object' || typeof other !== 'object' || !one || !other || Array.isArray(one) !== Array.isArray(other)) return false
    const [parts, others] = [one as Record<string, unknown>, other as Record<string, unknown>]
    const [keys, theirs] = [Object.keys(parts), Object.keys(others)]
    return keys.length === theirs.length && keys.every((key, i) => theirs[i] === key && others[key] === parts[key])
  }
  return VIEW_FIELDS.every((field) => alike(was[field], view[field]))
}

/** A view (`view`, `was` before the change) with what its frames came over moved out (`keptClearOfFrames`). */
function clearedFrames(before: Workspace, ws: Workspace, view: View, was: View | undefined): Workspace {
  const there = (onView: View) => ({ ...ws, views: replaceView(ws, onView) })
  const notes = stickyNotes(ws)
  const opened = view.scope !== undefined
  const stood = was && opened ? new Set([...inTheFramesWay(before, was), ...inTheEnclosingsWay(before, was, {})]) : new Set<string>()
  const taken = (id: string) => was !== undefined && isPlaced(was, id) && (was.positions[id]!.x !== view.positions[id]!.x || was.positions[id]!.y !== view.positions[id]!.y)
  const around = framesAround(view.groups ?? [])
  const blocked = framesBut(ws, notes, around)
  let next = view
  // Copied once, not for each card that goes elsewhere: a group made may send many out, one after the other.
  const toMoveOn = () => (next === view ? (next = { ...view, positions: { ...view.positions } }) : next)
  // The frame of the opened box first, then the boundary around it, which holds the frame.
  for (const boundary of opened ? [false, true] : []) {
    const now = there(next)
    const enclosing = boundary ? enclosingOf(now, view.id) : undefined
    if (boundary && !enclosing) continue
    const out = [...(boundary ? inTheEnclosingsWay(now, next, {}) : inTheFramesWay(now, next))].filter((id) => !stood.has(id) && !taken(id) && !notes.has(id))
    if (out.length === 0) continue
    const frame = enclosing ? enclosingFrame(now, next, enclosing.members, {}) : frameOf(now, next)
    movedOut(toMoveOn(), out, frame, blocked)
  }
  // Then each frame of a group: what none of its cards and frames is goes out of it. A card of
  // another frame would take that frame along: a card of this one that stands apart goes to the
  // others first.
  if (view.groups?.length) {
    const before = was && new Framed(was, {}, notes, framesAround(was.groups ?? []))
    const { cards, gone } = before ? elsewhere(before.view, next) : { cards: [], gone: [] }
    // Where no card that stands in a frame went elsewhere, and none has other cards, they are where they were.
    const stand = before !== undefined && before.view.groups === view.groups && !before.isFramed(cards) && !before.isFramed(gone)
    const now = new Framed(next, {}, notes, around, stand ? before.frames : undefined)
    const changed = new Set([...cards, ...(before ? outOfAFrame(before, now) : [])])
    let [order, inOrder] = [undefined as Map<string, number> | undefined, undefined as PlacedCard[] | undefined]
    /** The changed cards, in the view's order. */
    const changedCards = () => {
      if (inOrder) return inOrder
      const at = changed.size > 1 ? (order ??= new Map(Object.keys(next.positions).map((id, i) => [id, i]))) : undefined
      const ids = at ? [...changed].sort((a, b) => at.get(a)! - at.get(b)!) : [...changed]
      return (inOrder = ids.flatMap((id) => now.card(id) ?? []))
    }
    const come = comeIntoFrames(before, now, changedCards)
    /** Cards go elsewhere on the view as `move` puts them there. */
    const go = (ids: readonly string[], move: (on: View) => void) => {
      now.view = toMoveOn()
      move(now.view)
      now.moved(ids)
      for (const id of ids) changed.add(id)
      inOrder = undefined
    }
    for (const group of view.groups) {
      for (let round = 0; round < 8; round++) {
        const to = gatheredTo(next, group, now, come, notes, taken)
        if (!to) break
        go([to.id], (on) => (on.positions[to.id] = to.place))
      }
      const out = come(group.id).map((card) => card.id).filter((id) => !notes.has(id) && !taken(id))
      if (out.length === 0) continue
      const frame = now.frames.get(group.id)!
      blocked.frames = now.frames
      go(out, (on) => movedOut(on, out, frame, blocked, now.cards()))
    }
  }
  return next === view ? ws : there(next)
}

/**
 * Where a card of a group goes whose frame runs over cards of other frames for one of its own that
 * stands apart from the others: the one whose leaving frees most of them, beside the nearest of
 * the others (right, left, under, above), where the frame then comes over no card it did not hold.
 * None where the frame runs over none; a card that stood in its way before, or that the change
 * moved, stays, and so does a card for which no such place is near.
 */
function gatheredTo(view: View, group: ViewGroup, now: Framed, come: ComeInto, notes: ReadonlySet<string>, taken: (id: string) => boolean): { id: string; place: Point } | undefined {
  const isFramed = (card: PlacedCard) => now.around(card.id).size > 0
  const over = come(group.id).filter((card) => !notes.has(card.id))
  const covered = over.filter(isFramed)
  if (covered.length === 0 || group.members.length < 2) return undefined
  const outside = now.cards().filter((card) => !notes.has(card.id) && !now.around(card.id).has(group.id))
  const members: PlacedCard[] = group.members.filter((id) => isPlaced(view, id) && !notes.has(id)).map((id) => ({ id, ...cardBox(view, id, {}) }))
  const frames = (view.groups ?? []).filter((g) => g.parent === group.id).flatMap((g) => now.frames.get(g.id) ?? [])
  const without = (id: string) => [...members.filter((card) => card.id !== id), ...frames]
  // Without any other card the frame stays where it is, over the same cards.
  const outermost = holdingOut(members)
  let [member, most] = [undefined as PlacedCard | undefined, 0]
  for (const card of members) {
    if (!outermost.has(card.id) || taken(card.id)) continue
    const frame = frameAround(without(card.id))
    const freed = covered.length - (frame ? come(group.id, frame, outside).filter(isFramed).length : 0)
    if (freed > most) [member, most] = [card, freed]
  }
  if (!member) return undefined
  const { id, width, height, ...at } = member
  const others = group.members
    .filter((other) => other !== id && isPlaced(view, other))
    .map((other) => ({ box: cardBox(view, other, {}), far: Math.hypot(view.positions[other]!.x - at.x, view.positions[other]!.y - at.y) }))
    .sort((a, b) => a.far - b.far)
  const [before, rest] = [new Set(over.map((card) => card.id)), without(id)]
  for (const { box: o } of others) {
    for (const place of [
      { x: o.x + o.width + 120, y: o.y },
      { x: o.x - width - 120, y: o.y },
      { x: o.x, y: o.y + o.height + FRAME.gap },
      { x: o.x, y: o.y - height - FRAME.gap },
    ]) {
      const box = { ...place, width, height }
      if (!now.cards().every((card) => card.id === id || apart(box, box, card, card))) continue
      if (come(group.id, frameAround([...rest, box]), outside).every((card) => before.has(card.id) && !isFramed(card))) return { id, place }
    }
  }
  return undefined
}

/** The cards of a group of which none other of it reaches as far to one side: at most one for each side. */
function holdingOut(members: readonly PlacedCard[]): Set<string> {
  const found = new Set<string>()
  for (const reach of [(b: Point & Size) => -b.x, (b: Point & Size) => -b.y, (b: Point & Size) => b.x + b.width, (b: Point & Size) => b.y + b.height]) {
    const most = Math.max(...members.map(reach))
    const ids = new Set(members.filter((card) => reach(card) === most).map((card) => card.id))
    if (ids.size === 1) ids.forEach((id) => found.add(id))
  }
  return found
}

/** The cards a view's frame runs over though its box does not hold them: no sticky note, nor a card stuck on another; none while the box holds no card. */
function inTheFramesWay(ws: Workspace, view: View): Set<string> {
  const notes = stickyNotes(ws)
  const ids = Object.keys(view.positions).filter((id) => !notes.has(id) && stuckTo(view, id) === undefined)
  if (!ids.some((id) => holds(ws, view, id))) return new Set()
  const frame = frameOf(ws, view)
  return new Set(
    ids.filter((id) => {
      if (holds(ws, view, id)) return false
      const card = cardBox(view, id, {})
      return !apart(card, card, frame, frame)
    }),
  )
}

/** What `movedOut` keeps cards out of, which it asks for one card after the other. */
interface Blocked {
  by: (view: View, id: string) => (Point & Size)[]
  /** Where the frames of the view's groups are, until a card that stands in one goes elsewhere. */
  frames: Map<string, Point & Size> | undefined
  /** Said of each card that went elsewhere. */
  moved: (id: string) => void
}

/**
 * The frames of a view a card must keep out of: the frame of the opened box and the boundary around
 * it unless they hold it, each frame of a group it is not in (`around`: those it is in).
 */
function framesBut(ws: Workspace, notes: ReadonlySet<string>, around: FramesAround): Blocked {
  const by = (view: View, id: string) => {
    const found: (Point & Size)[] = []
    if (view.scope !== undefined) {
      const onView = { ...ws, views: replaceView(ws, view) }
      if (!holds(onView, view, id)) {
        if (Object.keys(view.positions).some((card) => holds(onView, view, card))) found.push(frameOf(onView, view))
        const enclosing = enclosingOf(onView, view.id)
        if (enclosing && !enclosing.members.includes(id)) found.push(enclosingFrame(onView, view, enclosing.members, {}))
      }
    }
    blocked.frames ??= frameBoxes(view, {}, notes)
    for (const [group, frame] of blocked.frames) if (!around(id).has(group)) found.push(frame)
    return found
  }
  const blocked: Blocked = {
    frames: undefined,
    by,
    moved: (id) => {
      if (around(id).size > 0) blocked.frames = undefined
    },
  }
  return blocked
}

/**
 * Cards of a view moved out of a frame, the outermost first: above it or under it, the side each
 * stood on, at the first free place from where it was that is in no frame it must keep out of
 * (`blocked`). They go there on the view itself, whose places are a copy of its own
 * (`clearedFrames`): one of them all for each card made a group slow to make.
 */
function movedOut(view: View, ids: readonly string[], frame: Point & Size, blocked: Blocked, cards: readonly PlacedCard[] = cardsInTheWay(view, {})): void {
  const middle = frame.y + frame.height / 2
  const box = (id: string) => cardBox(view, id, {})
  const side = (id: string) => box(id).y + box(id).height / 2 - middle
  const leaving = new Set(ids)
  // Those still to go are in nobody's way.
  const others: (Point & Size)[] = cards.filter((card) => !leaving.has(card.id))
  for (const id of [...ids].sort((a, b) => Math.abs(side(b)) - Math.abs(side(a)))) {
    const { width, height, ...was } = box(id)
    const above = side(id) < 0
    const frames = blocked.by(view, id)
    // What is above or below a row is in the way of no place of it.
    const inTheRow = ({ top, bottom }: Sides) => {
      const reaches = (other: Point & Size) => !(top >= other.y + other.height + CARD_GAP || bottom + CARD_GAP <= other.y)
      return [...others.filter(reaches), ...frames.filter(reaches)].map(sidesOf)
    }
    let to = { x: was.x, y: above ? frame.y - FRAME.gap - height : frame.y + frame.height + FRAME.gap }
    let at = sidesOf({ ...to, width, height })
    let row = inTheRow(at)
    // Along the row first; where every place of it is taken, a row further out.
    for (let tries = 0; tries < 400 && !row.every((other) => clearAcross(at, other)); tries++) {
      const isLast = tries % 20 === 19
      to = isLast ? { x: was.x, y: to.y + (above ? -(height + FRAME.gap) : height + FRAME.gap) } : { x: to.x + 320, y: to.y }
      at = sidesOf({ ...to, width, height })
      if (isLast) row = inTheRow(at)
    }
    view.positions[id] = to
    blocked.moved(id)
    others.push({ ...to, width, height })
  }
}

// Flows (J13): C4's dynamic diagram (c4model.com/diagrams/dynamic), how elements of the static
// model work together at run time for one feature or use case, as numbered interactions. A flow
// is a view that was added, with cards and a layout of its own; each step goes along a
// connection of the model, so the model stays one, and has its own text, which no other view
// shows (a connection's label is the same on every view).

/** Whether a view is a flow (J13). */
export function isFlow(view: View | undefined): boolean {
  return view?.flow !== undefined
}

/** One more view of the box a view is about that is a flow, under a name: empty, with no steps. */
export function addFlow(ws: Workspace, likeViewId: string, name: string): Workspace {
  const added = addView(ws, likeViewId, name, false)
  if (added === ws) return ws
  const made = added.views.at(-1)!
  return { ...added, views: replaceView(added, { ...made, flow: { steps: [] } }) }
}

/** The ends of a step, in its direction: a reply goes from the connection's end to its start. */
export function stepEnds(ws: Workspace, step: FlowStep): { from: string; to: string } | undefined {
  const connection = ws.model.connections.find((c) => c.id === step.connection)
  if (!connection) return undefined
  return step.reverse ? { from: connection.to, to: connection.from } : { from: connection.from, to: connection.to }
}

/**
 * The connections a step of a flow can go along: those whose ends can both stand on it. On a flow
 * inside a box neither end may be that box or what it stands in: they are around the view.
 */
export function flowSteppable(ws: Workspace, viewId: string): Connection[] {
  const view = findView(ws, viewId)
  if (!view?.flow) return []
  const shows = (id: string) => {
    const object = objectById(ws, id)
    return object !== undefined && canShow(ws, view, object)
  }
  return ws.model.connections.filter((c) => shows(c.from) && shows(c.to))
}

/**
 * The connections a step of a flow is offered along: of those it can go along, the ones drawn on
 * a diagram of the same box, and those whose ends both stand on the flow already.
 */
export function flowAtHand(ws: Workspace, viewId: string): Connection[] {
  const view = findView(ws, viewId)
  if (!view?.flow) return []
  const drawn = new Set(ws.views.filter((v) => v.scope === view.scope && !v.flow).flatMap((v) => v.connections))
  const on = (id: string) => isPlaced(view, id)
  return flowSteppable(ws, viewId).filter((c) => drawn.has(c.id) || (on(c.from) && on(c.to)))
}

/** What a step says besides its text. `technology`: `''` takes it away; left out, it stays. */
export interface StepDetails {
  technology?: string
  /** Against the connection's direction: a reply. Left out, it stays. */
  reverse?: boolean
}

/** A step with a text and details, tidied: no spaces around, nothing empty kept. */
function withStepDetails(step: FlowStep, text: string, details: StepDetails): FlowStep {
  const { technology: oldTechnology, reverse: oldReverse, ...rest } = step
  const technology = details.technology === undefined ? oldTechnology : details.technology.trim()
  const reverse = details.reverse === undefined ? oldReverse === true : details.reverse
  return { ...rest, text: text.trim(), ...(technology && { technology }), ...(reverse && { reverse: true as const }) }
}

/** A flow view with other steps, in the style it has. */
function withSteps(ws: Workspace, view: View, steps: FlowStep[]): Workspace {
  return { ...ws, views: replaceView(ws, { ...view, flow: { ...view.flow, steps } }) }
}

/** Draw a flow in a style (J97): collaboration or sequence. Refused for a view that is no flow and a style there is not. */
export function setFlowStyle(ws: Workspace, viewId: string, style: FlowStyle): Workspace {
  const view = findView(ws, viewId)
  if (!view?.flow || !(FLOW_STYLES as readonly string[]).includes(style) || flowStyle(view) === style) return ws
  const { style: _old, ...rest } = view.flow
  return { ...ws, views: replaceView(ws, { ...view, flow: style === 'sequence' ? { ...rest, style } : rest }) }
}

/**
 * Add a step to a flow along a connection, at a place in the order (0 the first; by default the
 * last). Its ends come onto the flow when they are not on it, the one it starts from first.
 * Refused on a view that is no flow, for a text that says nothing and for a connection whose ends
 * cannot both stand on the flow (`flowSteppable`).
 */
export function addFlowStep(
  ws: Workspace,
  viewId: string,
  connectionId: string,
  text: string,
  details: StepDetails = {},
  position?: number,
): Workspace {
  const view = findView(ws, viewId)
  if (!view?.flow || text.trim() === '' || !flowSteppable(ws, viewId).some((c) => c.id === connectionId)) return ws
  const steps = view.flow.steps
  const numbers = steps.map((step) => Number(/^s(\d+)$/.exec(step.id)?.[1] ?? 0))
  const step = withStepDetails({ id: `s${Math.max(0, ...numbers) + 1}`, connection: connectionId, text }, text, details)
  let placed = ws
  for (const end of Object.values(stepEnds(ws, step)!)) {
    if (!isPlaced(findView(placed, viewId)!, end)) placed = placeObject(placed, viewId, end)
  }
  const at = position === undefined || !Number.isFinite(position) ? steps.length : Math.max(0, Math.min(Math.floor(position), steps.length))
  return withSteps(placed, findView(placed, viewId)!, [...steps.slice(0, at), step, ...steps.slice(at)])
}

/** Change a step's text, technology or way round. Refused for a text that says nothing. */
export function editFlowStep(ws: Workspace, viewId: string, stepId: string, text: string, details: StepDetails = {}): Workspace {
  const view = findView(ws, viewId)
  const old = view?.flow?.steps.find((step) => step.id === stepId)
  if (!view?.flow || !old || text.trim() === '') return ws
  const changed = withStepDetails(old, text, details)
  if (changed.text === old.text && changed.technology === old.technology && changed.reverse === old.reverse) return ws
  return withSteps(ws, view, view.flow.steps.map((step) => (step === old ? changed : step)))
}

/** Put a step at another place in the order of its flow (0 the first). */
export function moveFlowStep(ws: Workspace, viewId: string, stepId: string, position: number): Workspace {
  const view = findView(ws, viewId)
  const steps = view?.flow?.steps ?? []
  const from = steps.findIndex((step) => step.id === stepId)
  if (!view || from === -1 || !Number.isFinite(position)) return ws
  const to = Math.max(0, Math.min(Math.floor(position), steps.length - 1))
  if (to === from) return ws
  const rest = steps.filter((_, i) => i !== from)
  return withSteps(ws, view, [...rest.slice(0, to), steps[from]!, ...rest.slice(to)])
}

/**
 * The cards a step of a flow alone holds there: its ends that no other step of the flow goes
 * through, in its direction. What it brought onto the flow, which goes with it.
 */
export function stepOnlyEnds(ws: Workspace, viewId: string, stepId: string): string[] {
  const steps = findView(ws, viewId)?.flow?.steps ?? []
  const step = steps.find((each) => each.id === stepId)
  const ends = step && stepEnds(ws, step)
  if (!ends) return []
  const others = new Set(steps.filter((each) => each !== step).flatMap((each) => Object.values(stepEnds(ws, each) ?? {})))
  return [...new Set([ends.from, ends.to])].filter((id) => !others.has(id))
}

/**
 * Delete a step of a flow, and take off its cards that no other step goes through: a flow shows
 * only what takes part (J13). Its other cards stay, and so do cards that were no end of it.
 */
export function removeFlowStep(ws: Workspace, viewId: string, stepId: string): Workspace {
  const view = findView(ws, viewId)
  const steps = view?.flow?.steps ?? []
  if (!view || !steps.some((step) => step.id === stepId)) return ws
  const alone = stepOnlyEnds(ws, viewId, stepId)
  return takeCardsOff(withSteps(ws, view, steps.filter((step) => step.id !== stepId)), viewId, alone)
}

/**
 * Every flow without the steps that can no longer be told: along a connection that is gone, or
 * with an end that is no card of the flow any more. What stays is the same object as before.
 */
function keptSteps(ws: Workspace): Workspace {
  let changed = false
  const views = ws.views.map((view) => {
    if (!view.flow) return view
    const kept = view.flow.steps.filter((step) => {
      const ends = stepEnds(ws, step)
      return ends !== undefined && isPlaced(view, ends.from) && isPlaced(view, ends.to)
    })
    if (kept.length === view.flow.steps.length) return view
    changed = true
    return { ...view, flow: { ...view.flow, steps: kept } }
  })
  return changed ? { ...ws, views } : ws
}

/** A step with its number on its flow (1 the first). */
export interface NumberedStep {
  number: number
  step: FlowStep
}

/** What a step says on its line: "1. Submits the cart [HTTPS]". */
export function stepLabel({ number, step }: NumberedStep): string {
  return `${number}. ${step.text}${step.technology ? ` [${step.technology}]` : ''}`
}

/**
 * A line of a flow: between two cards, one way round, with the steps that go along it. Its label
 * lists them by their numbers: "1. Submits the cart [HTTPS] / 3. Pays".
 */
export interface FlowLine {
  from: string
  to: string
  steps: NumberedStep[]
  /** On a communication diagram (J112), which has no steps: the messages along the line, each with its number by nesting. */
  messages?: { number: string; message: Message }[]
  label: string
}

/**
 * The lines a flow draws: one per pair of cards and way round, in the order of their first step.
 * A communication diagram (J112) draws its interaction's messages so (`communicationLines`).
 */
export function flowLines(ws: Workspace, viewId: string): FlowLine[] {
  const view = findView(ws, viewId)
  if (isCommunicationView(view)) {
    const interaction = ownOf(ws.interactions, view!.interaction!)
    return interaction ? communicationLines(interaction, (id) => isPlaced(view!, id)) : []
  }
  if (!view?.flow) return []
  const lines = new Map<string, Omit<FlowLine, 'label'>>()
  view.flow.steps.forEach((step, i) => {
    const ends = stepEnds(ws, step)
    if (!ends) return
    const key = `${ends.from} ${ends.to}`
    const line = lines.get(key) ?? { ...ends, steps: [] }
    line.steps.push({ number: i + 1, step })
    lines.set(key, line)
  })
  return [...lines.values()].map((line) => ({ ...line, label: line.steps.map(stepLabel).join(' / ') }))
}

/** Whether a box stands on an interconnection view (SysML 4/10): the view inside it, where it would be a general view, is one too. */
function standsOnInterconnection(ws: Workspace, object: ModelObject): boolean {
  const around = ws.views.find((v) => v.scope === object.parent && v.name === undefined)
  return around !== undefined && nearestNotation(ws, around) === 'sysmlInterconnection'
}

/** Whether a SysML interconnection line runs between two parts or ports a box owns, or the ports of its parts. */
function connectsParts(ws: Workspace, objectId: string): boolean {
  const owned = (id: string) => {
    const object = objectById(ws, id)
    return object?.parent === objectId || (isPort(object) && objectById(ws, object?.parent)?.parent === objectId)
  }
  return ws.model.connections.some((c) => isInterconnectionLine(c.sysml?.metaclass) && owned(c.from) && owned(c.to))
}

/** The id the first view inside an object is made with. */
const firstViewId = (objectId: string) => `inside-${objectId}`

/** Make sure the view that looks inside an object exists. Any object can be opened. */
export function ensureViewInside(ws: Workspace, objectId: string): Workspace {
  const object = objectById(ws, objectId)
  if (!object || findViewInside(ws, objectId)) return ws
  // A SysML element (SysML 1/10) opens onto a general view of what it owns, an action or a state onto
  // its behaviour's view (SysML 6/10); from an interconnection view, a part onto one (SysML 4/10).
  const inside = sysmlNotationInside(object.sysml)
  const notation = notationInside(object.uml) ?? (inside === 'sysmlGeneral' && standsOnInterconnection(ws, object) ? 'sysmlInterconnection' : inside)
  const view: View = { id: firstViewId(objectId), scope: objectId, positions: {}, connections: [], ...(notation && { notation }) }
  return { ...ws, views: [...ws.views, view] }
}

/**
 * The view an object opens onto from a view, by its id: the one that looks inside it. From an added
 * view, the object's view with the same name when it has one (J74), so a layer such as "Deployment"
 * is followed down; else its first view, which may not be there yet (`openView` makes it).
 * `undefined` for an object or a view that is not there.
 */
export function viewToOpen(ws: Workspace, fromViewId: string, objectId: string): string | undefined {
  const from = findView(ws, fromViewId)
  if (!from) return undefined
  const object = objectById(ws, objectId)
  // A node of an interaction overview (J116) opens onto a view of the interaction it names; until
  // there is one (`interactionOpened` makes it), onto nothing.
  if (opensOntoInteraction(object?.uml)) return interactionViewOf(ws, objectId)
  const first = findViewInside(ws, objectId)?.id ?? (object && firstViewId(objectId))
  if (first === undefined) return undefined
  return ws.views.find((v) => v.scope === objectId && v.name === from.name)?.id ?? first
}

/**
 * Open an object: the view it opens onto (`viewToOpen`), where it is the frame around its parts.
 * Creates the object's first view the first time, also when it opens another: the breadcrumb leads
 * up through it. `undefined` where there is nothing to open.
 */
export function drillDown(
  ws: Workspace,
  fromViewId: string,
  objectId: string,
): { workspace: Workspace; viewId: string } | undefined {
  const viewId = viewToOpen(ws, fromViewId, objectId)
  if (viewId === undefined) return undefined
  if (opensOntoInteraction(objectById(ws, objectId)?.uml)) return { workspace: ws, viewId }
  return { workspace: syncView(ensureViewInside(ws, objectId), viewId), viewId }
}

/**
 * A view as it is when it is opened: created the first time (`inside-<object>`) and brought up to
 * date (`syncView`). A view inside an object brings the views on the way down to it along, for
 * the breadcrumb.
 */
export function openView(ws: Workspace, viewId: string): Workspace {
  if (findView(ws, viewId)) return syncView(ws, viewId)
  const objectId = /^inside-(.*)$/.exec(viewId)?.[1]
  if (objectId === undefined) return ws
  const opened = ancestors(ws, objectId).reduceRight((made, object) => ensureViewInside(made, object.id), ws)
  return syncView(opened, viewId)
}

/**
 * Bring a view up to date with the model. Only adds; what is there keeps its place.
 * - The Overview shows every object that stands inside no other, and the connections between them;
 *   but for an infrastructure node and a deployment node, which stand only where they are put
 *   (J82, J83).
 * - Inside a deployment node, what stands in it is its own nodes and what was deployed in it;
 *   around its frame, as for any box, what that is connected to, each where it runs (J83).
 * - The view inside an object shows what that object and its parts are connected to, around its
 *   frame (`withNeighbours`), and every connection that has an end at one of its parts.
 * - A view that was added (it has a name) gets no cards by itself, only the connections between
 *   the cards somebody put on it.
 */
export function syncView(ws: Workspace, viewId: string): Workspace {
  const view = findView(ws, viewId)
  // A flow shows its steps, and none of the connections of the model (J13); a sequence diagram its messages (J107).
  if (!view || view.flow || view.interaction) return ws
  let synced = view
  if (view.context !== undefined) {
    // A System Context view (J95) fills itself, around its box.
    synced = findView(withContext(ws, view), view.id) ?? view
  } else if (view.name !== undefined) {
    // Nothing is put there.
  } else if (view.scope === undefined) {
    for (const object of ws.model.objects) {
      const leftOff = synced.leftOff?.includes(object.id) === true
      if (object.parent === undefined && !isInfrastructureNode(object) && !isDeploymentNode(object) && !isPlaced(synced, object.id) && !leftOff) {
        synced = place(synced, object.id)
      }
    }
  } else {
    synced = findView(withNeighbours(ws, view), view.id) ?? view
  }
  // The ports of its boxes come with them, and those of the box it is inside onto its frame (J109).
  synced = withPorts(ws, synced)
  const own = (id: string) => view.scope === undefined || holds(ws, view, id)
  const shown = isListedIn(synced.connections)
  const missing = ws.model.connections.filter(
    (c) => !shown(c.id) && isPlaced(synced, c.from) && isPlaced(synced, c.to) && (own(c.from) || own(c.to)),
  )
  if (synced === view && missing.length === 0) return ws
  const connections = [...synced.connections, ...missing.map((c) => c.id)]
  return { ...ws, views: replaceView(ws, { ...synced, connections }) }
}

/**
 * Whether an id is in a list, asked for ids that mostly come in its own order, as the lines of the
 * model do of its largest view: a set of the list is made only once they part.
 */
function isListedIn(list: readonly string[]): (id: string) => boolean {
  let next = 0
  let all: Set<string> | undefined
  return (id) => {
    if (list[next] !== id) return (all ??= new Set(list)).has(id)
    next++
    return true
  }
}

/** What the Overview is called. */
const OVERVIEW = 'Overview'

/** The way from the Overview down to a view, for the breadcrumb: every object it is inside. */
export function breadcrumb(ws: Workspace, viewId: string): { viewId: string; label: string }[] {
  const view = findView(ws, viewId)
  const down = ancestors(ws, view?.scope).reverse()
  // Each level leads back to its view that shows the box opened from it: its first view when that
  // does, else an added one that does (a deployment node is on "Deployment", J83).
  const back = (scope: string | undefined, first: View | undefined, child: string | undefined, label: string) => {
    const shows = (v: View) => child !== undefined && isPlaced(v, child)
    const named = first && shows(first) ? undefined : ws.views.find((v) => v.scope === scope && v.name !== undefined && !v.flow && shows(v))
    return named ? { viewId: named.id, label: `${label}: ${named.name}` } : first ? { viewId: first.id, label } : undefined
  }
  const root = back(undefined, findView(ws, ROOT_VIEW_ID), down[0]?.id, OVERVIEW) ?? { viewId: ROOT_VIEW_ID, label: OVERVIEW }
  const trail = down.flatMap((object, i) => {
    const entry = back(object.id, findViewInside(ws, object.id), down[i + 1]?.id, object.name)
    return entry ? [entry] : []
  })
  return [root, ...trail]
}

/**
 * What a diagram shows of the connections made inside its cards: that the two cards which hold
 * their ends are connected, this way round. `connections` are the ones it stands for, in the
 * order they were made.
 */
export interface LiftedConnection {
  from: string
  to: string
  connections: Connection[]
}

/**
 * What a lifted line says (C4: every relationship is labelled): the one connection it stands for,
 * with its technology; for several, how many.
 */
export function liftedLabel(lifted: LiftedConnection): { label?: string; technology?: string } {
  if (lifted.connections.length !== 1) return { label: `${lifted.connections.length} connections` }
  const [{ label, technology }] = lifted.connections as [Connection]
  return { ...(label !== undefined && { label }), ...(technology !== undefined && { technology }) }
}

/**
 * The connections a view shows one level up from where they were made: at least one end is
 * inside a card of the view, not on the view itself. One entry per pair of cards and direction,
 * however many connections it stands for; what it says is `liftedLabel`. None where the view has a
 * connection of its own between the same two cards, the same way round: that one was drawn
 * there and says it already. None for a connection of an infrastructure node that is not on the
 * view itself (`reachesCard`, J82). Derived every time, never stored, so they cannot go stale.
 */
export function liftedConnections(ws: Workspace, viewId: string): LiftedConnection[] {
  const view = findView(ws, viewId)
  // A flow draws its steps only (J13), a sequence diagram its messages (J107).
  if (!view || view.flow || view.interaction) return []
  // The end itself, a box it stands in, else the deployment nodes it runs in (J83), each instance
  // of this diagram's environment (J91).
  const within = environmentOfObject(ws, view.scope)
  const scopeIsNode = isDeploymentNode(objectById(ws, view.scope))
  const structural = (o: ModelObject): EndCard | undefined => {
    if (!isPlaced(view, o.id)) return undefined
    // What is deployed in the node this diagram is inside is that instance, of its environment.
    const environment = scopeIsNode && view.deployed?.includes(o.id) ? within : environmentOfObject(ws, o.id)
    return { card: o.id, ...(environment !== undefined && { environment }) }
  }
  const instance = (node: string) => ancestors(ws, node).find((o) => isPlaced(view, o.id))?.id
  const own = new Set(view.connections)
  const drawn = new Set(ws.model.connections.filter((c) => own.has(c.id)).map((c) => `${c.from} ${c.to}`))
  const lifted = new Map<string, LiftedConnection>()
  for (const connection of ws.model.connections) {
    if (own.has(connection.id)) continue
    const froms = endCards(ws, connection.from, structural, instance, within)
    const tos = endCards(ws, connection.to, structural, instance, within)
    for (const fromCard of froms) {
      for (const toCard of tos) {
        const [from, to] = [fromCard.card, toCard.card]
        if (!sameEnvironment(fromCard, toCard) || from === to) continue
        if (from === connection.from && to === connection.to) continue
        if (!reachesCard(ws, connection.from, from) || !reachesCard(ws, connection.to, to)) continue
        const key = `${from} ${to}`
        if (drawn.has(key)) continue
        const entry = lifted.get(key) ?? { from, to, connections: [] }
        if (!entry.connections.includes(connection)) entry.connections.push(connection)
        lifted.set(key, entry)
      }
    }
  }
  return [...lifted.values()]
}

/** Create a connection in the model between two objects on a view, and show it there. */
/**
 * Whether a connection can be drawn between two cards of a view. On the view inside a box one
 * end at least has to be inside that box: its parts connect with each other and with what stands
 * outside its frame, but two objects outside it are connected on a diagram they are on. A card
 * can be connected with itself (J105: a state's self-transition).
 */
export function connectable(ws: Workspace, viewId: string, from: string, to: string): boolean {
  const view = findView(ws, viewId)
  // A flow goes along the connections of the model; they are made on the other views (J13).
  if (!view || view.flow || view.interaction || !isPlaced(view, from) || !isPlaced(view, to)) return false
  return view.scope === undefined || holds(ws, view, from) || holds(ws, view, to)
}

/** The id of a new line: `c` and how many there are with it, or the next that none has. */
function nextLineId(lines: readonly Connection[]): string {
  let n = lines.length + 1
  if (!lines.some((line) => line.id === `c${n}`)) return `c${n}`
  const taken = new Set(lines.map((line) => line.id))
  while (taken.has(`c${n}`)) n++
  return `c${n}`
}

export function connect(
  ws: Workspace,
  viewId: string,
  from: string,
  to: string,
  label?: string,
  /** What it is in UML, when it is drawn as a UML relationship (`tidyUmlConnection`). */
  uml?: UmlConnection,
  /** What it is in SysML v2, when it is drawn as a SysML relationship (`tidySysmlConnection`). */
  sysml?: SysmlConnection,
): Workspace {
  const view = findView(ws, viewId)
  if (!view || !connectable(ws, viewId, from, to)) return ws
  const id = nextLineId(ws.model.connections)
  const typed = tidyUmlConnection(uml)
  // A transition's line says its parts (J105), whatever label was given.
  const system = tidySysmlConnection(sysml)
  // A SysML succession or transition says its parts too (SysML 6/10).
  const said = typed?.metaclass === 'Transition' ? transitionLabel(typed) : isSysmlBehaviourLine(system?.metaclass) ? sysmlLineLabel(system) : label
  const connection = withLabel({ id, from, to, ...(typed && { uml: typed }), ...(system && { sysml: system }) }, said)
  return {
    model: { ...ws.model, connections: [...ws.model.connections, connection] },
    views: replaceView(ws, { ...view, connections: [...view.connections, connection.id] }),
  }
}

/**
 * Say what a connection is for and, optionally, how it is made (protocol or technology).
 * Leave `technology` out to keep the one it has; pass `''` to remove it.
 */
export function setConnectionLabel(
  ws: Workspace,
  connectionId: string,
  label: string,
  technology?: string,
): Workspace {
  const old = ws.model.connections.find((c) => c.id === connectionId)
  if (!old) return ws
  let changed = withLabel(old, label)
  if (technology !== undefined) {
    const { technology: _old, ...rest } = changed
    const trimmed = technology.trim()
    changed = trimmed ? { ...rest, technology: trimmed } : rest
  }
  if (changed.label === old.label && changed.technology === old.technology) return ws
  const connections = ws.model.connections.map((c) => (c === old ? changed : c))
  return { ...ws, model: { ...ws.model, connections } }
}

/** Give a connection one of the colours, or none (`undefined`): the line is then the usual grey. */
export function setConnectionColour(ws: Workspace, connectionId: string, colour: LineColour | undefined): Workspace {
  const old = ws.model.connections.find((c) => c.id === connectionId)
  if (!old || old.colour === colour) return ws
  if (colour !== undefined && !isLineColour(colour)) return ws
  const { colour: _old, ...rest } = old
  const changed: Connection = colour === undefined ? rest : { ...rest, colour }
  return { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c) => (c === old ? changed : c)) } }
}

/**
 * Say what a connection is in UML (an association with its ends, a generalization), as
 * `tidyUmlConnection` keeps it; `undefined`: nothing in UML any more. A transition's line says
 * its parts (J105); another kind keeps the words its line has.
 */
export function setConnectionUml(ws: Workspace, connectionId: string, uml: UmlConnection | undefined): Workspace {
  const old = ws.model.connections.find((c) => c.id === connectionId)
  if (!old) return ws
  const typed = tidyUmlConnection(uml)
  if (sameUml(typed, old.uml)) return ws
  const { uml: _old, ...rest } = old
  const kept: Connection = typed?.metaclass === 'Transition' ? withLabel(rest, transitionLabel(typed)) : rest
  const changed: Connection = typed === undefined ? kept : { ...kept, uml: typed }
  return { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c) => (c === old ? changed : c)) } }
}

/**
 * Say what a connection is in SysML v2 (a specialization, a redefinition), as `tidySysmlConnection`
 * keeps it; `undefined`: nothing in SysML any more. What it is in UML stays as it is.
 */
export function setConnectionSysml(ws: Workspace, connectionId: string, sysml: SysmlConnection | undefined): Workspace {
  const old = ws.model.connections.find((c) => c.id === connectionId)
  if (!old) return ws
  const typed = tidySysmlConnection(sysml)
  if (sameSysml(typed, old.sysml)) return ws
  const { sysml: _old, ...rest } = old
  const kept: Connection = isSysmlBehaviourLine(typed?.metaclass) ? withLabel(rest, sysmlLineLabel(typed)) : rest
  const changed: Connection = typed === undefined ? kept : { ...kept, sysml: typed }
  return { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c) => (c === old ? changed : c)) } }
}

/** Give a view a notation (a UML class diagram), or none (`undefined`): a hint, see `View.notation`. */
export function setViewNotation(ws: Workspace, viewId: string, notation: ViewNotation | undefined): Workspace {
  const view = findView(ws, viewId)
  if (!view || view.notation === notation || (notation !== undefined && !isViewNotation(notation))) return ws
  const { notation: _old, ...rest } = view
  return { ...ws, views: replaceView(ws, notation === undefined ? rest : { ...rest, notation }) }
}

/** Draw a connection's line dashed or dotted (J85); `undefined`: solid again. */
export function setConnectionLine(ws: Workspace, connectionId: string, line: LineStyle | undefined): Workspace {
  const old = ws.model.connections.find((c) => c.id === connectionId)
  if (!old || old.line === line) return ws
  if (line !== undefined && !isLineStyle(line)) return ws
  const { line: _old, ...rest } = old
  const changed: Connection = line === undefined ? rest : { ...rest, line }
  return { ...ws, model: { ...ws.model, connections: ws.model.connections.map((c) => (c === old ? changed : c)) } }
}

/** The title of a diagram: "Overview" for the start diagram, else the name of the object it is inside. */
export function viewTitle(ws: Workspace, viewId: string): string {
  const view = findView(ws, viewId)
  if (!view) return ''
  // C4 titles a System Context diagram after its system (J95).
  if (view.context !== undefined) return `${objectById(ws, view.context)?.name ?? ''}: ${CONTEXT_VIEW_NAME}`
  const about = view.scope === undefined ? OVERVIEW : (objectById(ws, view.scope)?.name ?? '')
  // A deployment node's own diagram says its type first, as C4 titles a diagram (J83).
  if (view.name === undefined && isDeploymentNode(objectById(ws, view.scope))) return `${DEPLOYMENT_VIEW_NAME}: ${about}`
  return view.name === undefined ? about : `${about}: ${view.name}`
}

/** The C4 diagram types (c4model.com/diagrams), as titles name them: "Container View: …" (J93). */
export type C4ViewType = 'System Landscape' | 'System Context' | 'Container' | 'Component' | 'Code' | 'Dynamic' | 'Deployment'

/**
 * The notation a view is drawn in: its own, else that of its box's first view, else that of the
 * view its box stands on, up to the Overview (J93). The library "Add shape" opens on (J89); the
 * view keeps none of its own by it.
 */
export function effectiveNotation(ws: Workspace, viewId: string): ViewNotation | undefined {
  const view = findView(ws, viewId)
  return view && nearestNotation(ws, view)
}

function nearestNotation(ws: Workspace, view: View): ViewNotation | undefined {
  const first = (scope: string | undefined) => ws.views.find((v) => v.scope === scope && v.name === undefined)
  let at: View | undefined = view
  for (let step = 0; at && step <= ws.views.length; step++) {
    if (at.notation !== undefined) return at.notation
    if (at.name !== undefined) at = first(at.scope)
    else if (at.scope === undefined) return undefined
    else at = first(objectById(ws, at!.scope)?.parent)
  }
  return undefined
}

/** Whether a view is drawn in C4: the nearest notation decides (`effectiveNotation`). */
function drawnInC4(ws: Workspace, view: View): boolean {
  return nearestNotation(ws, view) === 'c4'
}

/**
 * The C4 diagram a view is, read off what it shows (J93). The model keeps no diagram types and
 * limits nothing by them (docs/agents/c4.md): this only names one, for the title, and only where
 * the view is drawn in C4 (`drawnInC4`): opening a box is no C4 level. Undefined where C4 has no
 * diagram for it: inside a plain box, a person, a piece of code.
 */
export function viewType(ws: Workspace, viewId: string): C4ViewType | undefined {
  const view = findView(ws, viewId)
  if (!view || !drawnInC4(ws, view)) return undefined
  // A flow tells a feature or use case in numbered steps: C4's dynamic diagram.
  if (view.flow) return 'Dynamic'
  // A UML sequence diagram (J107) or communication diagram (J112) is none of C4's: its frame says `sd` and its name.
  if (view.interaction) return undefined
  // The view of one box on the Overview (J95), whatever it shows.
  if (view.context !== undefined) return 'System Context'
  const scope = view.scope === undefined ? undefined : objectById(ws, view.scope)
  // Where containers run: the view inside a node, and an added view with the nodes as its cards.
  if (isDeploymentNode(scope) || isInfrastructureNode(scope)) return 'Deployment'
  if (view.name !== undefined) {
    const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
    if (Object.keys(view.positions).some((id) => isDeploymentNode(objects.get(id)))) return 'Deployment'
    // Or the nodes are frames around the cards (J52), as the examples draw them.
    if (view.groups?.some((group) => group.type?.startsWith('Deployment Node'))) return 'Deployment'
  }
  if (view.scope === undefined) return 'System Landscape'
  switch (scope?.kind) {
    case 'softwareSystem':
      return 'Container'
    case 'container':
      return 'Component'
    case 'component':
      return 'Code'
    default:
      return undefined
  }
}

/**
 * The title C4 gives a diagram, its type and its scope (J93): "Container View: Online Shop"; an
 * added view's name after a dash, "Container View: Online Shop - Runtime", as the site names a
 * deployment view after its system and environment; a deployment node's own view "Deployment
 * View: Data centre". Without a type, the view's title (`viewTitle`): "Ideas", "Ideas: Later".
 * The canvas, the export and the text formats write it; the tabs, the breadcrumb and the history
 * keep the short `viewTitle`.
 */
export function diagramTitle(ws: Workspace, viewId: string): string {
  const type = viewType(ws, viewId)
  const view = findView(ws, viewId)
  if (view?.interaction && view.name !== undefined) return `sd ${view.name}`
  if (!type || !view) return viewTitle(ws, viewId)
  return `${type} View: ${diagramScope(ws, view)}`
}

/**
 * The scope a typed title names after its type: the box (or the Overview), then the view's name
 * after a dash. A System Context view's is its box alone (J95), as the book titles one; a
 * Component diagram's names the box its container stands in first, as the book does ("Ride
 * Platform - Ride API").
 */
function diagramScope(ws: Workspace, view: View): string {
  const named = (id: string | undefined) => objectById(ws, id)
  if (view.context !== undefined) return named(view.context)?.name ?? ''
  const scope = named(view.scope)
  const around = scope?.kind === 'container' ? named(scope.parent) : undefined
  const about = view.scope === undefined ? OVERVIEW : `${around ? `${around.name} - ` : ''}${scope?.name ?? ''}`
  return view.name === undefined ? about : `${about} - ${view.name}`
}

/**
 * The parts of a view's title as the canvas sets them (J93): the type ("Container View"), absent
 * where there is none, and the scope after it ("Online Shop - Runtime"; without a type the
 * view's title, "Ideas: Later"). `box` is the scope of the box's first view, which the heading
 * shows on every view of the box; `view` the rest, which the tab says.
 */
export function titleParts(ws: Workspace, viewId: string): { type?: string; box: string; view: string } {
  const type = viewType(ws, viewId)
  const view = findView(ws, viewId)
  if (!view) return { box: '', view: '' }
  const full = type ? diagramScope(ws, view) : viewTitle(ws, viewId)
  const box = type ? diagramScope(ws, { ...view, name: undefined }) : viewTitle(ws, viewsOf(ws, viewId)[0]?.id ?? viewId)
  return { ...(type && { type: `${type} View` }), box, view: full.startsWith(box) ? full.slice(box.length) : '' }
}

/**
 * The C4 level a text format writes a view as: the formats are C4's (Mermaid's C4 diagrams, D2 as
 * the export writes it) and need one. The Overview is a context diagram; the view inside a
 * software system a container diagram; inside anything else a component diagram.
 */
function exchangeLevel(ws: Workspace, view: View): C4Level {
  const scope = objectById(ws, view.scope)
  if (!scope) return 'context'
  return scope.kind === 'softwareSystem' ? 'container' : 'component'
}

/** What a view shows, as the format-neutral `Diagram` that every `DiagramFormat` converts. */
export function viewToDiagram(ws: Workspace, viewId: string): Diagram {
  const view = findView(ws, viewId)
  if (!view) throw new DiagramFormatError(`Unknown view: ${viewId}`)
  const shown = new Set(view.connections)
  return {
    level: exchangeLevel(ws, view),
    elements: ws.model.objects
      .filter((o) => isPlaced(view, o.id))
      .map(({ parent: _parent, ...element }) => element),
    relationships: ws.model.connections
      .filter((c) => shown.has(c.id))
      .map(({ id: _id, ...relationship }) => relationship),
  }
}

/**
 * The open diagram as a text format writes it (export): what the canvas shows, not only the
 * view's own connections. It carries the diagram's title; inside an object (Container, Component
 * diagram) that object is the boundary around its parts; a connector that stands for connections
 * of objects inside its cards is written as those connections, between the cards; the object's
 * own connections run to the boundary, unless one to a card inside says it more exactly. Icons
 * and the places of the cards are left out, unless the editor gives what it draws (`drawn`, #42: by the
 * ids of the workspace): then they are the diagram's `layout`, by its ids. Ids are made unique also
 * without regard to case, as D2 reads them.
 */
export function diagramOfView(ws: Workspace, viewId: string, drawn?: DiagramLayout): Diagram {
  const view = findView(ws, viewId)
  if (!view) throw new DiagramFormatError(`Unknown view: ${viewId}`)
  const placed = ws.model.objects.filter((o) => isPlaced(view, o.id))
  const scope = view.scope !== undefined ? objectById(ws, view.scope) : undefined
  // The formats know two frames: a software system's, and a container's for every other box.
  const boundaryKind = scope === undefined ? undefined : scope.kind === 'softwareSystem' ? 'softwareSystem' : 'container'
  const isInside = (id: string) => holds(ws, view, id)
  // The box around the opened one, a boundary around its frame and its other parts (J96).
  const around = boundaryKind ? enclosingOf(ws, viewId) : undefined

  // Ids that differ only in case get a number.
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  for (const object of [...(around ? [around.box] : []), ...(boundaryKind ? [scope!] : []), ...placed]) {
    let id = object.id
    for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${object.id}${n}`
    taken.add(id.toLowerCase())
    ids.set(object.id, id)
  }
  const idOf = (id: string) => ids.get(id) ?? id

  // A card stuck on another (a sticky note, a port: J109) says on which.
  const stuck = (id: string) => stuckTo(view, id)
  // A constraint on a connection (#42) is named by its relationship there, not by its id.
  const element = ({ parent: _parent, icons: _icons, sources: _sources, ...rest }: ModelObject): DiagramElement => {
    const { connection: _connection, ...uml } = rest.uml ?? { metaclass: 'Class' }
    return {
      ...rest,
      id: idOf(rest.id),
      ...(rest.uml?.connection !== undefined && { uml }),
      ...(stuck(rest.id) !== undefined && { attachedTo: idOf(stuck(rest.id)!) }),
    }
  }
  /** The constraints on a connection that stand on the view, by their ids in the diagram. */
  const constraintsOf = (connection: string) => placed.filter((o) => o.uml?.metaclass === 'Constraint' && o.uml.connection === connection).map((o) => idOf(o.id))
  const members = boundaryKind ? placed.filter((o) => isInside(o.id)) : []
  const aroundMembers = around ? placed.filter((o) => around.members.includes(o.id)) : []
  // The members stand together, where the first of them is: those of the boundary around first,
  // then the boundary's own, as the formats write them.
  const enclosed = [...aroundMembers, ...members]
  const first = placed.find((o) => enclosed.includes(o))
  const elements = placed.flatMap((o) => {
    if (!enclosed.includes(o)) return [element(o)]
    return o === first ? enclosed.map(element) : []
  })

  const relationships: Relationship[] = []
  const seen = new Set<string>()
  const add = (from: string, to: string, connection: { label?: string; technology?: string; colour?: LineColour; line?: LineStyle; uml?: UmlConnection; sysml?: SysmlConnection; constraints?: string[]; messages?: Relationship['messages'] }) => {
    const relationship: Relationship = {
      from,
      to,
      ...(connection.label !== undefined && { label: connection.label }),
      ...(connection.technology !== undefined && { technology: connection.technology }),
      ...(connection.colour !== undefined && { colour: connection.colour }),
      ...(connection.line !== undefined && { line: connection.line }),
      ...(connection.uml !== undefined && { uml: connection.uml }),
      ...(connection.sysml !== undefined && { sysml: connection.sysml }),
      ...(connection.constraints !== undefined && connection.constraints.length > 0 && { constraints: connection.constraints }),
      ...(connection.messages !== undefined && { messages: connection.messages }),
    }
    const key = JSON.stringify(relationship)
    if (seen.has(key)) return
    seen.add(key)
    relationships.push(relationship)
  }
  const shown = new Set(view.connections)
  for (const c of ws.model.connections) if (shown.has(c.id)) add(c.from, c.to, { ...c, constraints: constraintsOf(c.id) })
  // One level up a line says its one connection, or how many it stands for (`liftedLabel`).
  for (const lifted of liftedConnections(ws, viewId)) add(lifted.from, lifted.to, liftedLabel(lifted))
  // A flow draws its numbered steps, and nothing else (J13); a communication diagram its links,
  // each with its messages for the writers that draw a line each way (J112, #43).
  for (const line of flowLines(ws, viewId)) {
    const messages = line.messages?.map(({ number, message }) => ({ number, text: message.text, ...(message.from !== line.from && { back: true as const }) }))
    add(line.from, line.to, { label: line.label, ...(messages && messages.length > 0 && { messages }) })
  }
  if (boundaryKind && !view.flow && !view.interaction) {
    const outside = new Set(placed.filter((o) => !isInside(o.id)).map((o) => o.id))
    const explicit = new Set<string>()
    for (const r of relationships) {
      if (isInside(r.from) && outside.has(r.to)) explicit.add(r.to)
      if (isInside(r.to) && outside.has(r.from)) explicit.add(r.from)
    }
    for (const c of ws.model.connections) {
      const inwards = c.to === scope!.id
      if (!inwards && c.from !== scope!.id) continue
      const end = inwards ? c.from : c.to
      const other = ancestors(ws, end).find((o) => outside.has(o.id))?.id
      if (other === undefined || explicit.has(other) || !reachesCard(ws, end, other)) continue
      if (inwards) add(other, scope!.id, c)
      else add(scope!.id, other, c)
    }
  }

  // The frames of the view (its groups), outer frames first, for the writers that draw them (an
  // activity's partitions): each with the elements it holds itself. Only on a view drawn in a
  // UML notation, whose writers are the ones that draw them: the C4 formats read no frames back.
  const written = new Set(elements.map((e) => e.id))
  const groups = view.notation !== undefined && view.notation !== 'c4' ? (view.groups ?? []) : []
  const depth = (group: ViewGroup): number => {
    let found = 0
    for (let at = group.parent; at !== undefined && found < groups.length; at = groups.find((g) => g.id === at)?.parent) found++
    return found
  }
  const frames: DiagramFrame[] = [...groups]
    .sort((a, b) => depth(a) - depth(b))
    .map((group) => ({
      id: group.id,
      name: group.name,
      ...(group.style !== undefined && { style: group.style }),
      ...(group.parent !== undefined && { parent: group.parent }),
      members: elements.map((e) => e.id).filter((id) => written.has(id) && group.members.some((member) => idOf(member) === id)),
    }))

  return {
    level: exchangeLevel(ws, view),
    title: diagramTitle(ws, viewId),
    elements,
    relationships: relationships.map((r) => ({ ...r, from: idOf(r.from), to: idOf(r.to) })),
    // C4 taken on from a view up the boxes too, so the view it is brought onto is titled as this one.
    ...(view.notation !== undefined ? { notation: view.notation } : drawnInC4(ws, view) && { notation: 'c4' as const }),
    // A sequence diagram (J107): its interaction, by the elements' ids. A communication diagram
    // (J112) gives its boxes and numbered lines, as a flow does.
    ...(view.interaction !== undefined && !isCommunicationView(view) && ownOf(ws.interactions, view.interaction) && { interaction: interactionByIds(ws.interactions![view.interaction]!, idOf) }),
    // What a communication diagram's lines do not say of its interaction (#44), for D2 and Mermaid.
    ...(isCommunicationView(view) && ownOf(ws.interactions, view.interaction!) && { communication: communicationOutline(ws.interactions![view.interaction!]!, idOf) }),
    // An interaction overview (J116): the lines each inline interaction's frame shows, for PlantUML.
    ...withInlineMessages(ws, placed, idOf),
    // The interactions its nodes and refs name, whole (#42), for XMI.
    ...withReferred(ws, view, placed, idOf),
    ...(frames.length > 0 && { frames }),
    // The profiles it shows or whose stereotypes its boxes have (UML 15/15), for XMI.
    ...withProfiles(profilesShown(ws, [...(scope ? [scope.id] : []), ...placed.map((o) => o.id)], idOf)),
    ...(boundaryKind && {
      boundary: { id: idOf(scope!.id), kind: boundaryKind, name: scope!.name, members: members.map((o) => idOf(o.id)), ...(scope!.uml && { uml: scope!.uml }) },
    }),
    ...(around && {
      enclosing: {
        id: idOf(around.box.id),
        kind: around.box.kind === 'softwareSystem' ? ('softwareSystem' as const) : ('container' as const),
        name: around.box.name,
        members: aroundMembers.map((o) => idOf(o.id)),
        ...(around.box.uml && { uml: around.box.uml }),
      },
    }),
    ...(drawn && { layout: layoutByIds(drawn, idOf) }),
  }
}

/** What the editor draws (#42), by the ids of the workspace, given by the ids of the diagram (`diagramOfView`). */
function layoutByIds(drawn: DiagramLayout, idOf: (id: string) => string): DiagramLayout {
  const byIds = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).map(([id, value]) => [idOf(id), value]))
  return {
    boxes: byIds(drawn.boxes),
    lines: drawn.lines.map((line) => ({ ...line, from: idOf(line.from), to: idOf(line.to) })),
    ...(drawn.lifelines && { lifelines: byIds(drawn.lifelines) }),
    ...(drawn.messages && { messages: drawn.messages }),
    ...(drawn.fragments && { fragments: drawn.fragments }),
  }
}

/**
 * The open diagram as C4's deployment diagram (J91), for a format that writes one (Mermaid's
 * C4Deployment, which draws no line to a node): every deployment node on it with all that stands
 * in it, nested (`inside`), the instances of containers and software systems in their nodes (one
 * element per instance, ids made unique as `diagramOfView` does), the other cards beside them, and
 * the relationships between the elements that hold their ends, each instance with those of its
 * own environment only. Inside a node, that node is the outermost element, around what the view
 * holds. `undefined` for a view that is no deployment diagram: neither inside a deployment node
 * nor showing one, or a flow.
 */
export function deploymentDiagramOfView(ws: Workspace, viewId: string): Diagram | undefined {
  const view = findView(ws, viewId)
  if (!view || view.flow || view.interaction) return undefined
  const objectOf = (id: string | undefined) => objectById(ws, id)
  const scope = objectOf(view.scope)
  const scopeIsNode = isDeploymentNode(scope)
  const placed = ws.model.objects.filter((o) => isPlaced(view, o.id))
  if (!scopeIsNode && !placed.some((o) => isDeploymentNode(o))) return undefined

  const taken = new Set<string>()
  const fresh = (id: string) => {
    let unique = id
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${id}${n}`
    taken.add(unique.toLowerCase())
    return unique
  }
  const elements: DiagramElement[] = []
  /** The element of each box written as itself, by the box's id. */
  const written = new Map<string, string>()
  /** The element of each instance, by its node's and its box's id. */
  const instances = new Map<string, string>()
  const write = (object: ModelObject, inside?: string): string => {
    const { parent: _parent, icons: _icons, ...rest } = object
    const id = fresh(object.id)
    elements.push({ ...rest, id, ...(inside !== undefined && { inside }) })
    return id
  }
  /** A box and, for a deployment node, all it holds: its own parts, nodes nested, and the instances deployed in it. */
  const writeBox = (object: ModelObject, inside?: string) => {
    if (written.has(object.id)) return
    const id = write(object, inside)
    written.set(object.id, id)
    if (!isDeploymentNode(object)) return
    for (const part of ws.model.objects) if (part.parent === object.id) writeBox(part, id)
    for (const deployed of findViewInside(ws, object.id)?.deployed ?? []) {
      if (deployedIn(ws, object.id, deployed)) instances.set(`${object.id} ${deployed}`, write(objectOf(deployed)!, id))
    }
  }
  if (scopeIsNode) writeBox(scope!)
  // What stands in a node on the view is written in it.
  for (const object of placed) {
    if (!ancestors(ws, object.id).slice(1).some((above) => isDeploymentNode(above) && isPlaced(view, above.id))) writeBox(object)
  }

  const within = environmentOfObject(ws, view.scope)
  const structural = (o: ModelObject): EndCard | undefined => {
    const card = written.get(o.id)
    const environment = environmentOfObject(ws, o.id)
    return card === undefined ? undefined : { card, ...(environment !== undefined && { environment }) }
  }
  const instance = (node: string, o: ModelObject) => instances.get(`${node} ${o.id}`)
  const relationships: Relationship[] = []
  const seen = new Set<string>()
  for (const connection of ws.model.connections) {
    for (const from of endCards(ws, connection.from, structural, instance, within)) {
      for (const to of endCards(ws, connection.to, structural, instance, within)) {
        if (!sameEnvironment(from, to) || from.card === to.card) continue
        const { id: _id, from: _from, to: _to, ...said } = connection
        const relationship: Relationship = { from: from.card, to: to.card, ...said }
        const key = JSON.stringify(relationship)
        if (seen.has(key)) continue
        seen.add(key)
        relationships.push(relationship)
      }
    }
  }
  return { level: 'deployment', title: diagramTitle(ws, viewId), elements, relationships }
}

/** Whether a diagram brought in is C4's deployment diagram: its nodes nest, and what is deployed in them is an instance (J91). */
const isDeployment = (diagram: Diagram) => diagram.level === 'deployment'

/**
 * The box of the workspace an element of a deployment diagram is an instance of: a container or
 * software system in a node, of the same kind and name (J91). `undefined` for a new box.
 */
function deploymentInstance(ws: Workspace, diagram: Diagram, element: DiagramElement): ModelObject | undefined {
  const inNode = diagram.elements.find((e) => e.id === element.inside)?.kind === 'deploymentNode'
  if (!inNode || (element.kind !== 'container' && element.kind !== 'softwareSystem')) return undefined
  return ws.model.objects.find((o) => o.kind === element.kind && o.name === element.name)
}

/**
 * Bring a deployment diagram (Mermaid's C4Deployment) onto an open diagram (J91). Its nodes are
 * new nodes, nested as in the file, the outermost ones on the open diagram. A container or
 * software system in a node is an instance: of the box of the workspace of the same kind and name
 * when there is one, deployed there once more; else a new box of that node. Anything else in a
 * node is a new box of it. A relationship the model has already (the same ends, text and
 * technology) is not made twice.
 */
function importDeployment(ws: Workspace, view: View, diagram: Diagram, places: Readonly<Record<string, Point & Partial<Size>>>): Workspace {
  const taken = new Set(ws.model.objects.map((o) => o.id))
  const fresh = (name: string) => {
    const id = uniqueId(name, (id) => taken.has(id))
    taken.add(id)
    return id
  }
  const scope = objectById(ws, view.scope)
  const instanceOf = (element: DiagramElement) => deploymentInstance(ws, diagram, element)
  const ids = new Map<string, string>()
  const deployedThere = new Set<string>()
  for (const element of diagram.elements) {
    const existing = instanceOf(element)
    if (existing) deployedThere.add(element.id)
    ids.set(element.id, existing?.id ?? fresh(element.name.trim() || element.id))
  }
  const objects: ModelObject[] = diagram.elements
    .filter((element) => !deployedThere.has(element.id))
    .map((element) => {
      const parent = element.inside !== undefined ? ids.get(element.inside) : scope?.id
      const instances = element.kind === 'deploymentNode' ? tidyInstances(element.instances) : undefined
      return {
        id: ids.get(element.id)!,
        kind: element.kind,
        name: element.name,
        ...(parent !== undefined && { parent }),
        ...(element.description !== undefined && { description: element.description }),
        ...(hasTechnology(element.kind) && element.technology !== undefined && { technology: element.technology }),
        ...(instances !== undefined && { instances }),
        ...(canBeExternal(element.kind) && element.external === true && { external: true }),
        ...(element.shape !== undefined && { shape: element.shape }),
        ...(element.fill !== undefined && { fill: element.fill }),
      }
    })
  const connections: Connection[] = [...ws.model.connections]
  const used = new Set(connections.map((c) => c.id))
  let next = connections.length + 1
  for (const r of diagram.relationships) {
    const [from, to] = [ids.get(r.from)!, ids.get(r.to)!]
    if (from === to || connections.some((c) => c.from === from && c.to === to && c.label === r.label && c.technology === r.technology)) continue
    while (used.has(`c${next}`)) next++
    used.add(`c${next}`)
    connections.push({
      id: `c${next++}`,
      from,
      to,
      ...(r.label !== undefined && { label: r.label }),
      ...(r.technology !== undefined && { technology: r.technology }),
      ...(r.colour !== undefined && { colour: r.colour }),
      ...(r.line !== undefined && { line: r.line }),
    })
  }
  let result: Workspace = { model: { objects: [...ws.model.objects, ...objects], connections }, views: ws.views }
  // The outermost elements on the open diagram, each at its place when that is free, as large as the place says.
  let open = findView(result, view.id)!
  for (const element of diagram.elements.filter((e) => e.inside === undefined)) {
    const given = ownOf(places, element.id)
    const size = given && !isStickyNote(element) && isSize({ width: given.width, height: given.height }) ? { width: given.width!, height: given.height! } : undefined
    open = placeWanted(open, ids.get(element.id)!, given && { x: given.x, y: given.y }, size)
  }
  result = { ...result, views: replaceView(result, open) }
  // Each node with what stands in it on its own diagram: its parts, and the instances deployed there.
  for (const node of diagram.elements.filter((e) => e.kind === 'deploymentNode')) {
    const nodeId = ids.get(node.id)!
    const children = diagram.elements.filter((e) => e.inside === node.id)
    if (children.length === 0) continue
    result = ensureViewInside(result, nodeId)
    const insideId = findViewInside(result, nodeId)!.id
    for (const child of children) {
      const childId = ids.get(child.id)!
      if (deployedThere.has(child.id)) result = placeObject(result, insideId, childId)
      else {
        const inside = findViewInside(result, nodeId)!
        if (!isPlaced(inside, childId)) result = { ...result, views: replaceView(result, place(inside, childId)) }
      }
    }
  }
  // Every view gets the connections between its cards that it shows (`syncView` adds no more).
  const made = new Set(connections.slice(ws.model.connections.length).map((c) => c.id))
  result = {
    ...result,
    views: result.views.map((v) => {
      if (v.flow || v.interaction) return v
      const add = [...made].filter((id) => {
        const c = connections.find((one) => one.id === id)!
        return !v.connections.includes(id) && isPlaced(v, c.from) && isPlaced(v, c.to) && (v.id === view.id || holds(result, v, c.from) || holds(result, v, c.to))
      })
      return add.length > 0 ? { ...v, connections: [...v.connections, ...add] } : v
    }),
  }
  return result
}

/**
 * Bring a diagram written as text (Mermaid, D2) into the model, onto an open diagram. Every
 * element becomes a new object, named as in the file, and every relationship a connection.
 * - What the file frames (its boundary) lives inside the frame. A frame of the same kind as the
 *   object the open diagram is inside is that object; another one becomes a new object on the
 *   open diagram, and its parts go on its own diagram.
 * - Everything else is added to the open diagram as if drawn there. Only when the file's frame is
 *   the open diagram's own object, what stands outside that frame stands outside the object too:
 *   beside it, one level up.
 * The open diagram gets the objects it can show, each at its place in `places` (by the file's id)
 * when that is free, and the connections between them. A place that says a size (XMI's, #43) gives
 * the card that size, unless the card has one of its own (a port, a note, a pseudostate: `ownSize`).
 * What stands inside a box of the file goes on the view inside it, at its place in `insidePlaces`
 * when that is free (SysML's import, SysML 2/10), else where there is room.
 */
export function importDiagram(
  ws: Workspace,
  viewId: string,
  diagram: Diagram,
  places: Readonly<Record<string, Point & Partial<Size>>> = {},
  /** Where the elements inside others go, by the file's ids, each on the view inside the box it stands in (SysML 2/10). */
  insidePlaces: Readonly<Record<string, Point & Partial<Size>>> = {},
  /**
   * The places are a drawing's (Excalidraw, draw.io, Miro: J180, J182, J67): each card lies where
   * it is wanted, on another card too (a text over a box's edge, a box as another's shadow), and
   * none is moved to be clear of the others. Without, only what is kept as drawn (J181) is.
   */
  asDrawn = false,
): Workspace {
  const view = findView(ws, viewId)
  if (!view) return ws
  diagram = withPortsFreed(diagram)
  try {
    validateDiagram(diagram)
  } catch {
    return ws
  }
  // A deployment diagram's containers are instances of those the workspace has (J91).
  if (isDeployment(diagram)) return view.flow ? ws : importDeployment(ws, view, diagram, places)
  const taken = new Set(ws.model.objects.map((o) => o.id))
  const fresh = (name: string) => {
    const id = uniqueId(name, (id) => taken.has(id))
    taken.add(id)
    return id
  }
  const scope = objectById(ws, view.scope)

  const objects: ModelObject[] = []
  const ids = new Map<string, string>()
  const boundary = diagram.boundary
  let frame: string | undefined
  /** Whether the boundary is a new object, with a diagram of its own. */
  let ownFrame = false
  if (boundary) {
    if (scope && scope.kind === boundary.kind) frame = scope.id
    else {
      frame = fresh(boundary.name)
      ownFrame = true
      objects.push({ id: frame, kind: boundary.kind, name: boundary.name, ...(scope && { parent: scope.id }), ...(tidyUmlElement(boundary.uml) && { uml: tidyUmlElement(boundary.uml) }) })
    }
    ids.set(boundary.id, frame)
  }
  const members = new Set(boundary?.members)
  /** Where what the file leaves outside its frame lives. */
  const outside = boundary && !ownFrame ? scope?.parent : scope?.id
  // Every element its id first: one may stand inside one that comes after it.
  for (const element of diagram.elements) ids.set(element.id, fresh(element.name.trim() || element.id))
  // The SysML v2 text it was read from (SysML 2/10), kept under an id of its own that its boxes name.
  const { context: _context, ...given } = diagram.sysmlSource ?? { id: '', text: '' }
  const sysmlSource = diagram.sysmlSource && { ...given, id: freeSysmlSourceId(ws), view: view.id }
  const sourced = (sysml: SysmlElement | undefined): SysmlElement | undefined =>
    sysml?.origin !== undefined && sysmlSource !== undefined && sysml.origin.source === diagram.sysmlSource!.id
      ? { ...sysml, origin: { ...sysml.origin, source: sysmlSource.id } }
      : sysml
  for (const element of diagram.elements) {
    // A port stuck on a box of the file is a part of that box (J109), and stands on it.
    const stuck = isPort(element) && element.attachedTo !== undefined ? ids.get(element.attachedTo) : undefined
    const parent = element.inside !== undefined ? ids.get(element.inside) : (stuck ?? (members.has(element.id) ? frame : outside))
    const id = ids.get(element.id)!
    objects.push({
      id,
      kind: element.kind,
      name: element.name,
      ...(parent !== undefined && { parent }),
      ...(element.description !== undefined && { description: element.description }),
      ...(hasTechnology(element.kind) && element.technology !== undefined && { technology: element.technology }),
      ...(canBeExternal(element.kind) && element.external === true && { external: true }),
      ...(element.shape !== undefined && { shape: element.shape }),
      ...(element.columns !== undefined && { columns: element.columns.map((column) => ({ ...column })) }),
      ...(element.fill !== undefined && !(element.fill === 'yellow' && element.shape === 'stickyNote') && { fill: element.fill }),
      ...(element.shape !== 'stickyNote' && validIcons(ws, element.icons) && element.icons.length > 0 && { icons: [...element.icons] }),
      ...(tidyUmlElement(element.uml) && { uml: tidyUmlElement(element.uml) }),
      ...(tidySysmlElement(element.sysml) && { sysml: sourced(tidySysmlElement(element.sysml)) }),
      // Kept as drawn (J181): its figures, until it is converted to a shape of ours.
      ...(element.svg !== undefined && { svg: element.svg }),
      // Its text a drawing's (J180): far out, shown small as the drawing shows it.
      ...(element.drawnText === true && { drawnText: true }),
    })
  }
  let next = ws.model.connections.length + 1
  const usedConnections = new Set(ws.model.connections.map((c) => c.id))
  /** The connection made of each relationship, by its place in the file. */
  const connectionAt = new Map<number, string>()
  const connections: Connection[] = diagram.relationships.flatMap((r, at) => {
    const [from, to] = [ids.get(r.from)!, ids.get(r.to)!]
    // A card connected with itself is kept only where the file says so (J105), not where two ends fell together.
    if (from === to && r.from !== r.to) return []
    while (usedConnections.has(`c${next}`)) next++
    const id = `c${next++}`
    usedConnections.add(id)
    connectionAt.set(at, id)
    return [
      {
        id,
        from,
        to,
        ...(r.label !== undefined && { label: r.label }),
        ...(r.technology !== undefined && { technology: r.technology }),
        ...(r.colour !== undefined && { colour: r.colour }),
        ...(r.line !== undefined && { line: r.line }),
        ...(tidyUmlConnection(r.uml) && { uml: tidyUmlConnection(r.uml) }),
        ...(tidySysmlConnection(r.sysml) && { sysml: tidySysmlConnection(r.sysml) }),
      },
    ]
  })

  // A constraint on a relationship (#42) names the connection made of it.
  const constrained = new Map<string, string>()
  diagram.relationships.forEach((r, at) => {
    const made = connectionAt.get(at)
    for (const note of r.constraints ?? []) if (made !== undefined && ids.has(note)) constrained.set(ids.get(note)!, made)
  })
  const placedObjects = objects.map((object) => {
    const on = constrained.get(object.id)
    return on !== undefined && object.uml?.metaclass === 'Constraint' ? { ...object, uml: { ...object.uml, connection: on } } : object
  })
  let result: Workspace = {
    model: { objects: [...ws.model.objects, ...placedObjects], connections: [...ws.model.connections, ...connections] },
    views: ws.views,
  }
  const byNew = new Map([...ids].map(([file, id]) => [id, file]))
  /** Each sticky note of the file stuck on a card, to that card, by their new ids. A port (J109) is its box's part, placed by `withPorts`. */
  const stuckOn = new Map(
    diagram.elements.flatMap((element) => (element.attachedTo === undefined || element.shape !== 'stickyNote' ? [] : [[ids.get(element.id)!, ids.get(element.attachedTo)!] as const])),
  )
  const show = (onView: View, wanted: (id: string) => (Point & Partial<Size>) | undefined, only?: string) => {
    let shown = onView
    // A port of the box the view is inside goes onto its frame with `withPorts`, as any port (J109).
    const lands = objects.filter((object) => (only === undefined || object.parent === only) && !isPort(object) && landsOn(result, onView, object))
    const landing = new Set(lands.map((object) => object.id))
    const onACard = (object: ModelObject) => landing.has(stuckOn.get(object.id) ?? '')
    // Where a card is wanted, without the size a file may say with it.
    const point = (id: string): Point | undefined => {
      const given = wanted(id)
      return given && { x: given.x, y: given.y }
    }
    shown = placeEach(
      shown,
      lands
        .filter((one) => !onACard(one))
        .map((object) => {
          const given = wanted(object.id)
          const size = ownSize(object) ?? (given && isSize({ width: given.width, height: given.height }) ? { width: given.width!, height: given.height! } : undefined)
          return { id: object.id, at: point(object.id), size, ...((asDrawn || object.svg !== undefined) && { asDrawn: true }) }
        }),
    )
    // A note stuck on a card lies where it is wanted, on anything; else over the card's top right corner.
    for (const object of lands.filter(onACard)) {
      const on = stuckOn.get(object.id)!
      const card = { ...shown.positions[on]!, ...cardSize(shown, on) }
      const at = point(object.id) ?? { x: card.x + card.width - STICKY_NOTE.width / 2, y: card.y - STICKY_NOTE.height / 2 }
      shown = withAttached(place(shown, object.id, at, STICKY_NOTE), { ...shown.attached, [object.id]: on })
    }
    // A port on its box's border where the file has it, or on the frame (J109); one the file
    // places nowhere and no other view shows, on the side its connectors go to (#44).
    const elsewhere = (port: ModelObject) => result.views.some((v) => stuckTo(v, port.id) === port.parent && isPlaced(v, port.id) && isPlaced(v, port.parent!))
    const free = objects.filter((object) => isPort(object) && object.parent !== undefined && !isPlaced(shown, object.id) && point(object.id) === undefined && !elsewhere(object))
    shown = importedPorts(result, withPorts(result, shown, point), free)
    // A flow shows no connection of the model (J13).
    const added = connections
      .filter((c) => !shown.flow && isPlaced(shown, c.from) && isPlaced(shown, c.to))
      .map((c) => c.id)
    return { ...shown, connections: [...shown.connections, ...added] }
  }
  // A class diagram brought onto a view without a notation makes it one: its export writes it back so.
  const shown = show(view, (id) => ownOf(places, byNew.get(id) ?? ''))
  result = { ...result, views: replaceView(result, diagram.notation !== undefined && view.notation === undefined && !view.flow ? { ...shown, notation: diagram.notation } : shown) }
  // The frames of the file (#44: D2's partitions), frames of the view around the same cards, each
  // of its style, one inside another: the innermost made first, so that the one around it, made
  // around all their cards, takes it in whole (`groupCards`).
  const frames = diagram.frames ?? []
  const deepMembers = (frame: DiagramFrame): string[] => [...frame.members, ...frames.filter((f) => f.parent === frame.id).flatMap(deepMembers)]
  const depth = (frame: DiagramFrame): number => {
    let found = 0
    for (let at = frame.parent; at !== undefined && found < frames.length; at = frames.find((f) => f.id === at)?.parent) found++
    return found
  }
  const hadGroups = new Set((view.groups ?? []).map((group) => group.id))
  /** The frame of the view each frame of the file became, by their ids. */
  const madeGroups = new Map<string, string>()
  for (const frame of view.flow ? [] : [...frames].sort((a, b) => depth(b) - depth(a))) {
    const cards = deepMembers(frame).flatMap((id) => (ids.has(id) ? [ids.get(id)!] : []))
    const before = new Set((findView(result, viewId)?.groups ?? []).map((group) => group.id))
    result = groupCards(result, viewId, cards, frame.name, undefined, frame.style, frame.colour !== undefined ? { colour: frame.colour } : {})
    const made = findView(result, viewId)?.groups?.find((group) => !before.has(group.id))
    if (made) madeGroups.set(frame.id, made.id)
  }
  // They keep the file's ids where the view has none of them and they are ids of frames (`g1`):
  // so a view's D2 imported onto a view without frames writes the same again.
  const wanted = [...madeGroups.keys()]
  if (wanted.length > 0 && wanted.length === frames.length && wanted.every((id) => /^g\d+$/.test(id) && !hadGroups.has(id))) {
    const renamed = new Map([...madeGroups].map(([file, made]) => [made, file]))
    const now = findView(result, viewId)!
    const groups = (now.groups ?? []).map((group) => ({
      ...group,
      id: renamed.get(group.id) ?? group.id,
      ...(group.parent !== undefined && { parent: renamed.get(group.parent) ?? group.parent }),
    }))
    result = { ...result, views: replaceView(result, withGroups(now, groups)) }
  }
  // Every new box that has something inside gets its diagram, with those cards on it.
  const holding = new Set(diagram.elements.flatMap((element) => (element.inside !== undefined ? [element.inside] : [])))
  const holders = [...(ownFrame && frame !== undefined ? [frame] : []), ...diagram.elements.filter((element) => holding.has(element.id)).map((element) => ids.get(element.id)!)]
  for (const holder of holders) {
    result = ensureViewInside(result, holder)
    // A SysML box whose parts are connected opens onto an interconnection view (SysML 4/10, J152).
    const opened = findViewInside(result, holder)
    if (opened?.notation === 'sysmlGeneral' && connectsParts(result, holder)) result = { ...result, views: replaceView(result, { ...opened, notation: 'sysmlInterconnection' }) }
    const inside = findViewInside(result, holder)
    // At the places given for what stands in it (SysML 2/10: its layout annotation, or arranged), else where there is room.
    if (inside) result = { ...result, views: replaceView(result, show(inside, (id) => ownOf(insidePlaces, byNew.get(id) ?? ''), holder)) }
    // The regions of a composite state (J105): a frame each on the view inside it.
    const regions = new Map<string, string[]>()
    for (const element of diagram.elements) {
      if (element.region === undefined || element.inside === undefined || element.inside !== byNew.get(holder)) continue
      regions.set(element.region, [...(regions.get(element.region) ?? []), ids.get(element.id)!])
    }
    for (const [name, members] of regions) if (inside) result = groupCards(result, inside.id, members, name)
  }
  // The switch of the box around the view inside a box (J96), as the file says it (SysML 3/10).
  for (const element of diagram.elements) {
    const id = ids.get(element.id)!
    if (element.viewEnclosing === undefined || result.model.objects.find((o) => o.id === id)?.parent === undefined) continue
    result = ensureViewInside(result, id)
    const inside = findViewInside(result, id)
    if (inside) result = { ...result, views: replaceView(result, { ...inside, enclosing: element.viewEnclosing }) }
  }
  // SysML v2's views (SysML 8/10): a view each, of the box that owns it in the text.
  // Their origins name the text's id in the workspace, as its boxes' do: the second text is no `s1`.
  const sysmlViews = diagram.sysmlViews?.map((one) =>
    sysmlSource !== undefined && one.sysml.origin?.source === diagram.sysmlSource!.id ? { ...one, sysml: { ...one.sysml, origin: { ...one.sysml.origin, source: sysmlSource.id } } } : one,
  )
  result = withSysmlViews(result, sysmlViews, ids, view.scope)
  if (sysmlSource === undefined) return result
  // The ports of its boxes on every view those stand on, as after every change (`keptPorts`): a part's
  // ports on the view of its owner's owner too (SysML 4/10), where the export then finds them.
  const ported = result
  const byBox = portsByBox(ported)
  result = { ...result, views: result.views.map((one) => withPorts(ported, one, undefined, byBox)) }
  // What the export would write at the end of the text now (SysML 3/10), each box named by what
  // stays the same through a rename: while it would write the same, the text comes back as it was read.
  const withSource: Workspace = { ...result, sysmlSources: [...(ws.sysmlSources ?? []), sysmlSource] }
  const layout = sysmlDrawingOf(sysmlDiagramOfView(withSource, view.id), true) ?? ''
  return { ...result, sysmlSources: [...(ws.sysmlSources ?? []), { ...sysmlSource, layout }] }
}

/**
 * The texts new since `before` with what the export would write at their end now (SysML 3/10):
 * after an import, once all that follows every change has run (what parts inherit, J152, nested
 * in their cards), so an unedited text comes back as it was read.
 */
export function withSysmlLayoutsCaptured(before: Workspace, after: Workspace): Workspace {
  const had = new Set((before.sysmlSources ?? []).map((source) => source.id))
  if (!after.sysmlSources?.some((source) => !had.has(source.id) && source.view !== undefined)) return after
  let changed = false
  const sources = after.sysmlSources.map((source) => {
    if (had.has(source.id) || source.view === undefined || findView(after, source.view) === undefined) return source
    const layout = sysmlDrawingOf(sysmlDiagramOfView(after, source.view), true) ?? ''
    if (layout === source.layout) return source
    changed = true
    return { ...source, layout }
  })
  return changed ? { ...after, sysmlSources: sources } : after
}

/** An id for one more SysML v2 text of the workspace: `s1`, `s2`, the first one free. */
function freeSysmlSourceId(ws: Workspace): string {
  const taken = new Set((ws.sysmlSources ?? []).map((source) => source.id))
  let n = 1
  while (taken.has(`s${n}`)) n++
  return `s${n}`
}

/**
 * The lines the open diagram will draw between the cards of an imported diagram, by the file's
 * ids, each with what it says (its text and, in brackets, its technology): the connections
 * between two of them, and one level up one line per pair and way round for what is inside them
 * (`liftedConnections`, `liftedLabel`). So the import lays the cards out with the room these
 * labels take, as "Arrange" does for the lines on the canvas.
 */
export function importedLines(ws: Workspace, viewId: string, diagram: Diagram): { from: string; to: string; label?: string }[] {
  const after = importDiagram(ws, viewId, diagram)
  const view = findView(after, viewId)
  if (after === ws || !view) return []
  // `importDiagram` adds the file's elements last, in their order (after a box of the frame); of a
  // deployment diagram not the instances of boxes the workspace has (J91).
  const added = after.model.objects.slice(ws.model.objects.length)
  const made = isDeployment(diagram) ? diagram.elements.filter((e) => !deploymentInstance(ws, diagram, e)) : diagram.elements
  const fileIds = new Map(added.slice(added.length - made.length).map((object, i) => [object.id, made[i]!.id]))
  const says = (c: { label?: string; technology?: string }) => [c.label, c.technology && `[${c.technology}]`].filter(Boolean).join(' ') || undefined
  const own = new Set(view.connections)
  const lines = [
    ...after.model.connections.filter((c) => own.has(c.id)).map((c) => ({ from: c.from, to: c.to, label: says(c) })),
    ...liftedConnections(after, viewId).map((line) => ({ from: line.from, to: line.to, label: says(liftedLabel(line)) })),
  ]
  return lines.flatMap(({ from, to, label }) => {
    const [a, b] = [fileIds.get(from), fileIds.get(to)]
    return a === undefined || b === undefined ? [] : [{ from: a, to: b, ...(label !== undefined && { label }) }]
  })
}

export function serializeWorkspace(ws: Workspace): string {
  return JSON.stringify(ws)
}

/**
 * A saved workspace with cards on a diagram that may not show them (a version of the editor put
 * containers of another system on a Container diagram, 2026-11-25) is taken without them, and
 * without the connectors that then have an end missing, instead of being refused as a whole.
 */
function mended(saved: Workspace): Workspace {
  const ws = keptLeftOff(withDeployments(withPortsOffThemselves(saved)))
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const views = ws.views.map((view) => {
    const scopeKnown = view.scope === undefined || objects.has(view.scope)
    const wrong = Object.keys(view.positions).filter((id) => {
      const object = objects.get(id)
      return object !== undefined && scopeKnown && !canShow(ws, view, object)
    })
    // Frames made before 2026-11-25 could hold cards from outside the box: taken without them.
    const outside = (view.groups ?? []).flatMap((group) => (Array.isArray(group?.members) ? group.members : [])).filter(
      (id) => scopeKnown && view.scope !== undefined && objects.has(id) && !holds(ws, view, id),
    )
    if (wrong.length === 0 && outside.length === 0) return withKnownSteps(ws, view)
    if (wrong.length === 0) return withKnownSteps(ws, withGroups(view, without(view.groups ?? [], new Set(outside))))
    const positions = Object.fromEntries(Object.entries(view.positions).filter(([id]) => !wrong.includes(id)))
    const { sizes: oldSizes, ...rest } = view
    const sizes = Object.entries(oldSizes ?? {}).filter(([id]) => !wrong.includes(id))
    const connections = view.connections.filter((id) => {
      const connection = ws.model.connections.find((c) => c.id === id)
      return !connection || (!wrong.includes(connection.from) && !wrong.includes(connection.to))
    })
    const kept = { ...rest, positions, connections, ...(sizes.length > 0 && { sizes: Object.fromEntries(sizes) }) }
    return withKnownSteps(ws, withGroups(kept, without(view.groups ?? [], new Set([...wrong, ...outside]))))
  })
  return views.every((view, i) => view === ws.views[i]) ? ws : { ...ws, views }
}

/**
 * A workspace that keeps ports of boxes that stand in or on them, as an import could make them
 * before 2026-12-23: such a port is a part of itself. It is a part of nothing then, and stuck on
 * nothing, as where the import is played from the log (`withPortsFreed`).
 */
function withPortsOffThemselves(ws: Workspace): Workspace {
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const freed = new Set<string>()
  for (const port of ws.model.objects) {
    if (port.parent === undefined || !isPort(port)) continue
    const passed = new Set<string>()
    for (let at: string | undefined = port.parent; at !== undefined && !passed.has(at); at = objects.get(at)?.parent) {
      if (at === port.id) freed.add(at)
      passed.add(at)
    }
  }
  if (freed.size === 0) return ws
  const off = ({ parent: _parent, ...object }: ModelObject): ModelObject => object
  return {
    ...ws,
    model: { ...ws.model, objects: ws.model.objects.map((object) => (freed.has(object.id) ? off(object) : object)) },
    views: ws.views.map((view) => {
      const stuck = Object.entries(view.attached ?? {})
      return stuck.some(([id]) => freed.has(id)) ? withAttached(view, Object.fromEntries(stuck.filter(([id]) => !freed.has(id)))) : view
    }),
  }
}

/**
 * A workspace saved before what a deployment node deploys was written down (J83, 2026-12-01):
 * every container and software system on the first view inside a node was deployed there. Not
 * the cards the view put around the frame by itself (`around`): a node that deploys nothing
 * itself, only in the nodes inside it, has no list of what it deploys either.
 */
function withDeployments(ws: Workspace): Workspace {
  let changed = false
  const views = ws.views.map((view) => {
    if (view.deployed !== undefined || view.name !== undefined || !isDeploymentNode(objectById(ws, view.scope))) return view
    const around = new Set(view.around ?? [])
    const deployed = Object.keys(view.positions).filter((id) => !around.has(id) && deploys(ws, view, id))
    if (deployed.length === 0) return view
    changed = true
    return { ...view, deployed }
  })
  return changed ? { ...ws, views } : ws
}

/**
 * A saved flow without the steps that go along a connection that is not there, or whose ends are
 * no cards of it, which a version that did not take them along could have left (J13). Anything
 * else that is wrong with a flow is for `validateWorkspace` to refuse.
 */
function withKnownSteps(ws: Workspace, view: View): View {
  const flow = view.flow as unknown
  if (!isObject(flow) || !Array.isArray(flow.steps)) return view
  const steps = flow.steps as unknown[]
  const kept = steps.filter((step) => {
    if (!isObject(step) || typeof step.connection !== 'string') return true
    const connection = ws.model.connections.find((c) => c.id === step.connection)
    return connection !== undefined && isObject(view.positions) && Object.hasOwn(view.positions, connection.from) && Object.hasOwn(view.positions, connection.to)
  })
  return kept.length === steps.length ? view : { ...view, flow: { ...flow, steps: kept } as Flow }
}

export function parseWorkspace(text: string): Workspace {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new DiagramFormatError('Not a workspace: invalid JSON')
  }
  const isShaped =
    isObject(value) &&
    isObject(value.model) &&
    Array.isArray(value.model.objects) &&
    Array.isArray(value.model.connections) &&
    Array.isArray(value.views) &&
    value.views.every(
      (view) =>
        isObject(view) &&
        isObject(view.positions) &&
        Array.isArray(view.connections) &&
        (view.sizes === undefined || isObject(view.sizes)),
    )
  if (!isShaped) throw new DiagramFormatError('Not a workspace')
  const ws = mended(upgrade(value as unknown as Workspace))
  validateWorkspace(ws)
  return ws
}

/**
 * A workspace saved by an earlier version:
 * - until 2026-11-21 the start view was saved with the id `context`;
 * - until 2026-11-25 a card carried up to six icons: the first is kept;
 * - until 2026-11-25 a view had a C4 level, and a software system had a System Context view
 *   besides the view inside it. Levels are dropped, and so are those views: an object has one
 *   view, the one that looks inside it.
 * - until 2026-12-02 a sequence diagram held its interaction itself (J107): it moves into the
 *   workspace, by an id the view names (`interactionsApart`).
 */
function upgrade(ws: Workspace): Workspace {
  const views = (ws.views as (View & { level?: string })[])
    .filter((view) => !(view.level === 'context' && view.scope !== undefined))
    .map(({ level, ...view }) =>
      view.id === 'context' && level === 'context' && view.scope === undefined ? { ...view, id: ROOT_VIEW_ID } : view,
    )
  const objects = ws.model.objects.map((object) =>
    Array.isArray(object.icons) && object.icons.length > MAX_ICONS ? { ...object, icons: object.icons.slice(0, MAX_ICONS) } : object,
  )
  return interactionsApart({
    model: { ...ws.model, objects },
    views,
    ...(ws.hints !== undefined && { hints: ws.hints }),
    ...(ws.key !== undefined && { key: ws.key }),
    ...(ws.tags !== undefined && { tags: ws.tags }),
    ...(ws.decisions !== undefined && { decisions: ws.decisions }),
    ...(ws.lastDecision !== undefined && { lastDecision: ws.lastDecision }),
    ...(ws.interactions !== undefined && { interactions: ws.interactions }),
    ...(ws.sysmlSources !== undefined && { sysmlSources: ws.sysmlSources }),
    ...(ws.iconSets !== undefined && { iconSets: ws.iconSets }),
  })
}

/** The SysML v2 texts the workspace keeps (SysML 2/10): their form, ids one of a kind. */
function validateSysmlSources(ws: Workspace): void {
  if (ws.sysmlSources === undefined) return
  if (!Array.isArray(ws.sysmlSources)) throw new DiagramFormatError('The SysML texts are no list')
  const ids = new Set<string>()
  for (const source of ws.sysmlSources) {
    const problem = sysmlSourceProblem(source)
    if (problem) throw new DiagramFormatError(`${problem[0]!.toUpperCase()}${problem.slice(1)}`)
    if (ids.has(source.id)) throw new DiagramFormatError(`Two SysML texts have the id ${source.id}`)
    ids.add(source.id)
  }
}

export function validateWorkspace(ws: Workspace): void {
  if (ws.key !== undefined) {
    const meanings = isObject(ws.key) ? ws.key.meanings : undefined
    if (!isObject(meanings) || !Object.values(meanings).every((meaning) => typeof meaning === 'string' && meaning.trim() !== '' && meaning.length <= MAX_KEY_MEANING)) {
      throw new DiagramFormatError('The meanings of the key are no texts')
    }
  }
  if (ws.hints !== undefined) {
    const names = (list: unknown) => list === undefined || (Array.isArray(list) && list.every((name) => typeof name === 'string'))
    if (!isObject(ws.hints) || !names(ws.hints.off) || !names(ws.hints.ignored)) {
      throw new DiagramFormatError('The settings of hints are no lists of names')
    }
  }
  validateTags(ws)
  validateDecisions(ws)
  validateSysmlSources(ws)
  validateIconSets(ws)
  const objects = new Map<string, ModelObject>()
  for (const object of ws.model.objects) {
    if (typeof object.id !== 'string' || !ELEMENT_ID.test(object.id)) {
      throw new DiagramFormatError(`Invalid object id: ${JSON.stringify(object.id)}`)
    }
    if (objects.has(object.id)) throw new DiagramFormatError(`Duplicate object id: ${object.id}`)
    if (!KINDS.includes(object.kind)) {
      throw new DiagramFormatError(`Object ${object.id} has an unknown kind: ${object.kind}`)
    }
    objects.set(object.id, object)
  }
  for (const object of ws.model.objects) {
    const parent = object.parent === undefined ? undefined : objects.get(object.parent)
    if (object.parent !== undefined && !parent) {
      throw new DiagramFormatError(`Object ${object.id} has an unknown parent: ${object.parent}`)
    }
    // An object is inside itself by no way round.
    const above = new Set<string>()
    for (let at = object.parent; at !== undefined; at = objects.get(at)?.parent) {
      if (at === object.id || above.has(at)) throw new DiagramFormatError(`Object ${object.id} is inside itself`)
      above.add(at)
    }
    if (!hasTechnology(object.kind) && object.technology !== undefined) {
      throw new DiagramFormatError(`A ${object.kind} has no technology: ${object.id}`)
    }
    if (object.instances !== undefined && (object.kind !== 'deploymentNode' || tidyInstances(object.instances) !== object.instances)) {
      throw new DiagramFormatError(`Object ${object.id} has instances that are not a deployment node's short count`)
    }
    if (object.icons !== undefined) {
      const icons = object.icons
      const fine =
        Array.isArray(icons) &&
        icons.length > 0 &&
        icons.length <= MAX_ICONS &&
        new Set(icons).size === icons.length &&
        icons.every(isIconName)
      if (!fine) throw new Error(`Object "${object.id}" has icons that are not icon names`)
    }
    if (!canBeExternal(object.kind) && object.external !== undefined) {
      throw new DiagramFormatError(`A ${object.kind} cannot be external: ${object.id}`)
    }
    if (object.shape !== undefined) {
      if (!isBoxShape(object.shape)) throw new DiagramFormatError(`Object ${object.id} has an unknown shape: ${String(object.shape)}`)
      if (!canHaveShape(object.kind)) throw new DiagramFormatError(`A ${object.kind} has no shape of its own to choose: ${object.id}`)
    }
    if (object.fill !== undefined && !isFillColour(object.fill)) {
      throw new DiagramFormatError(`Object ${object.id} has an unknown fill: ${String(object.fill)}`)
    }
    if (object.drawnText !== undefined && object.drawnText !== true) {
      throw new DiagramFormatError(`Object ${object.id} says whether its text is a drawing's with no true: ${String(object.drawnText)}`)
    }
    if (object.svg !== undefined) {
      const problem = svgDrawingProblem(object.svg)
      if (problem !== undefined) throw new DiagramFormatError(`Object ${object.id}: ${problem}`)
    }
    if (object.columns !== undefined) {
      if (object.shape !== 'table') throw new DiagramFormatError(`Object ${object.id} has columns but is no table`)
      const problem = columnsProblem(object.columns)
      if (problem) throw new DiagramFormatError(`Object ${object.id}: ${problem} (columns)`)
    }
    if (object.uml !== undefined) {
      const problem = umlElementProblem(object.uml)
      if (problem) throw new DiagramFormatError(`Object ${object.id}: ${problem} (UML)`)
    }
    if (object.sysml !== undefined) {
      const problem = sysmlElementProblem(object.sysml)
      if (problem) throw new DiagramFormatError(`Object ${object.id}: ${problem} (SysML)`)
    }
    if (object.sources !== undefined) {
      const problem = sourcesProblem(object.sources)
      if (problem) throw new DiagramFormatError(`Object ${object.id}: ${problem}`)
    }
  }

  const connections = new Map<string, Connection>()
  for (const connection of ws.model.connections) {
    if (connections.has(connection.id)) {
      throw new DiagramFormatError(`Duplicate connection id: ${connection.id}`)
    }
    if (!objects.has(connection.from) || !objects.has(connection.to)) {
      throw new DiagramFormatError(`Connection ${connection.id} refers to an unknown object`)
    }
    if (connection.colour !== undefined && !isLineColour(connection.colour)) {
      throw new DiagramFormatError(`Connection ${connection.id} has an unknown colour: ${String(connection.colour)}`)
    }
    if (connection.line !== undefined && !isLineStyle(connection.line)) {
      throw new DiagramFormatError(`Connection ${connection.id} has an unknown line: ${String(connection.line)}`)
    }
    if (connection.uml !== undefined) {
      const problem = umlConnectionProblem(connection.uml)
      if (problem) throw new DiagramFormatError(`Connection ${connection.id}: ${problem} (UML)`)
    }
    if (connection.sysml !== undefined) {
      const problem = sysmlConnectionProblem(connection.sysml)
      if (problem) throw new DiagramFormatError(`Connection ${connection.id}: ${problem} (SysML)`)
    }
    if (connection.sources !== undefined) {
      const problem = sourcesProblem(connection.sources)
      if (problem) throw new DiagramFormatError(`Connection ${connection.id}: ${problem}`)
    }
    connections.set(connection.id, connection)
  }

  if (ws.views.length === 0) throw new DiagramFormatError('A workspace needs at least one view')
  const views = new Set<string>()
  for (const view of ws.views) {
    if (views.has(view.id)) throw new DiagramFormatError(`Duplicate view id: ${view.id}`)
    views.add(view.id)
    const scope = view.scope === undefined ? undefined : objects.get(view.scope)
    if (view.scope !== undefined && !scope) {
      throw new DiagramFormatError(`View ${view.id} has an unknown scope: ${view.scope}`)
    }
    // The Overview looks inside nothing; every other view looks inside an object.
    if (view.id === ROOT_VIEW_ID && view.scope !== undefined) {
      throw new DiagramFormatError('The Overview looks inside an object')
    }
    // The cards a view put around its frame by itself: cards of it, inside a box.
    if (view.around !== undefined) {
      const around: unknown = view.around
      if (!Array.isArray(around) || around.length === 0 || new Set(around).size !== around.length || (view.scope === undefined && view.context === undefined)) {
        throw new DiagramFormatError(`View ${view.id} has an invalid list of the cards around its frame`)
      }
      for (const id of around) {
        if (typeof id !== 'string' || !isPlaced(view, id)) throw new DiagramFormatError(`View ${view.id} has around its frame a card it does not show: ${String(id)}`)
      }
    }
    // What the view leaves off (J94): known objects, none of them on it.
    if (view.leftOff !== undefined) {
      const leftOff: unknown = view.leftOff
      if (!Array.isArray(leftOff) || leftOff.length === 0 || new Set(leftOff).size !== leftOff.length || view.flow !== undefined) {
        throw new DiagramFormatError(`View ${view.id} has an invalid list of what it leaves off`)
      }
      for (const id of leftOff) {
        if (typeof id !== 'string' || !objects.has(id) || isPlaced(view, id)) {
          throw new DiagramFormatError(`View ${view.id} leaves off what it cannot: ${String(id)}`)
        }
      }
    }
    // What is deployed in a deployment node, on its first view only (J83).
    if (view.deployed !== undefined) {
      const deployed: unknown = view.deployed
      if (!Array.isArray(deployed) || deployed.length === 0 || new Set(deployed).size !== deployed.length) {
        throw new DiagramFormatError(`View ${view.id} has an invalid list of what is deployed`)
      }
      if (view.name !== undefined || !isDeploymentNode(scope)) {
        throw new DiagramFormatError(`View ${view.id} deploys, but is no first view of a deployment node`)
      }
      for (const id of deployed) {
        if (typeof id !== 'string' || !isPlaced(view, id) || !deploys(ws, view, id)) {
          throw new DiagramFormatError(`View ${view.id} deploys what it cannot: ${String(id)}`)
        }
      }
    }
    // A System Context view (J95): an added view of the Overview, of a box there is, one per box.
    if (view.context !== undefined) {
      const focus = typeof view.context === 'string' ? objects.get(view.context) : undefined
      if (!focus || view.scope !== undefined || view.name === undefined || view.flow !== undefined) {
        throw new DiagramFormatError(`View ${view.id} is a System Context view of nothing it can be: ${String(view.context)}`)
      }
      if (ws.views.some((v) => v !== view && v.context === view.context)) {
        throw new DiagramFormatError(`${view.context} has more than one System Context view`)
      }
    }
    // Whether the box around the opened one is drawn (J96): a switch, wherever it is kept.
    if (view.enclosing !== undefined && typeof view.enclosing !== 'boolean') {
      throw new DiagramFormatError(`View ${view.id} has an invalid switch of its boundary around`)
    }
    if (view.id !== ROOT_VIEW_ID && view.scope === undefined && view.name === undefined && ws.views.length > 1) {
      throw new DiagramFormatError(`View ${view.id} looks inside nothing`)
    }
    if (view.name !== undefined && (typeof view.name !== 'string' || view.name.trim() === '')) {
      throw new DiagramFormatError(`View ${view.id} has an invalid name`)
    }
    if (view.id === ROOT_VIEW_ID && view.name !== undefined) throw new DiagramFormatError('The Overview has no name of its own')
    if (view.notation !== undefined && !isViewNotation(view.notation)) {
      throw new DiagramFormatError(`View ${view.id} has an unknown notation: ${String(view.notation)}`)
    }
    const sysmlProblem = view.sysml === undefined ? undefined : sysmlViewProblem(view.sysml)
    if (sysmlProblem) throw new DiagramFormatError(`View ${view.id}: ${sysmlProblem}`)
    if (view.name === undefined && ws.views.some((v) => v !== view && v.scope === view.scope && v.name === undefined)) {
      throw new DiagramFormatError(`${view.scope ?? 'The Overview'} has more than one first view`)
    }
    for (const [id, point] of Object.entries(view.positions)) {
      const object = objects.get(id)
      if (!object) throw new DiagramFormatError(`View ${view.id} places an unknown object: ${id}`)
      if (!canShow(ws, view, object)) {
        throw new DiagramFormatError(`View ${view.id} must not show ${id}`)
      }
      if (!isObject(point) || typeof point.x !== 'number' || typeof point.y !== 'number') {
        throw new DiagramFormatError(`View ${view.id} has an invalid position for ${id}`)
      }
    }
    if (view.sizes !== undefined && !isObject(view.sizes)) {
      throw new DiagramFormatError(`View ${view.id} has invalid sizes`)
    }
    for (const [id, size] of Object.entries(view.sizes ?? {})) {
      if (!isPlaced(view, id)) {
        throw new DiagramFormatError(`View ${view.id} has a size for an object it does not show: ${id}`)
      }
      if (!isSize(size)) throw new DiagramFormatError(`View ${view.id} has an invalid size for ${id}`)
    }
    if (view.groups !== undefined && (!Array.isArray(view.groups) || view.groups.length === 0)) {
      throw new DiagramFormatError(`View ${view.id} has invalid groups`)
    }
    const grouped = new Set<string>()
    const groupIds = new Set<string>()
    for (const group of view.groups ?? []) {
      if (!isObject(group) || typeof group.id !== 'string' || !Array.isArray(group.members)) {
        throw new DiagramFormatError(`View ${view.id} has an invalid group`)
      }
      if (groupIds.has(group.id)) throw new DiagramFormatError(`View ${view.id} has two groups with the id ${group.id}`)
      groupIds.add(group.id)
      if (typeof group.name !== 'string' || group.name.trim() === '') {
        throw new DiagramFormatError(`View ${view.id} has a group without a name`)
      }
      if (group.type !== undefined && (typeof group.type !== 'string' || group.type.trim() === '')) {
        throw new DiagramFormatError(`View ${view.id} has a group with an invalid type`)
      }
      if (group.style !== undefined && !isGroupStyle(group.style)) {
        throw new DiagramFormatError(`View ${view.id} has a group with an unknown style: ${String(group.style)}`)
      }
      if (group.colour !== undefined && !isLineColour(group.colour)) {
        throw new DiagramFormatError(`View ${view.id} has a group with an unknown colour: ${String(group.colour)}`)
      }
      if (group.opacity !== undefined && !(Number.isInteger(group.opacity) && group.opacity >= 0 && group.opacity <= 100)) {
        throw new DiagramFormatError(`View ${view.id} has a group with an invalid opacity: ${String(group.opacity)}`)
      }
      if (group.parent !== undefined) {
        if (typeof group.parent !== 'string' || !view.groups!.some((g) => isObject(g) && g.id === group.parent)) {
          throw new DiagramFormatError(`View ${view.id} has a group that stands in a frame that is not there: ${group.id}`)
        }
        // Up from it, never back to it.
        const above = new Set<string>()
        for (let at: string | undefined = group.parent; at !== undefined; at = view.groups!.find((g) => g.id === at)?.parent) {
          if (at === group.id || above.has(at)) throw new DiagramFormatError(`View ${view.id} has a group inside itself: ${group.id}`)
          above.add(at)
        }
      }
      if (group.members.length === 0 && !view.groups!.some((g) => isObject(g) && g.parent === group.id)) {
        throw new DiagramFormatError(`View ${view.id} has a group without cards`)
      }
      for (const id of group.members) {
        if (typeof id !== 'string' || !isPlaced(view, id)) {
          throw new DiagramFormatError(`View ${view.id} groups a card it does not show: ${String(id)}`)
        }
        if (view.scope !== undefined && !holds(ws, view, id)) {
          throw new DiagramFormatError(`View ${view.id} groups a card from outside its box: ${id}`)
        }
        if (grouped.has(id)) throw new DiagramFormatError(`View ${view.id} has ${id} in two groups`)
        grouped.add(id)
      }
    }
    if (view.attached !== undefined && (!isObject(view.attached) || Object.keys(view.attached).length === 0)) {
      throw new DiagramFormatError(`View ${view.id} has invalid sticky notes`)
    }
    for (const [note, on] of Object.entries(view.attached ?? {})) {
      if (!isPlaced(view, note) || !(isStickyNote(objects.get(note)) || isPort(objects.get(note)))) {
        throw new DiagramFormatError(`View ${view.id} sticks something that is no sticky note of it: ${note}`)
      }
      if (typeof on !== 'string' || !isPlaced(view, on) || !sticksOn(objects.get(note), objects.get(on))) {
        throw new DiagramFormatError(`View ${view.id} sticks ${note} on what it cannot be stuck on: ${String(on)}`)
      }
    }
    for (const id of view.connections) {
      const connection = connections.get(id)
      if (!connection) throw new DiagramFormatError(`View ${view.id} shows an unknown connection: ${id}`)
      if (!isPlaced(view, connection.from) || !isPlaced(view, connection.to)) {
        throw new DiagramFormatError(`View ${view.id} shows connection ${id} without both its ends`)
      }
    }
    if (view.flow !== undefined) validateFlow(view, connections)
    // A sequence diagram (J107) or a communication diagram (J112).
    if (view.interaction !== undefined) validateInteractionView(ws, view)
  }
  validateInteractions(ws, new Set(objects.keys()))
}

/** A flow (J13) as the editor makes them: an added view that shows its steps and no connection. */
function validateFlow(view: View, connections: ReadonlyMap<string, Connection>): void {
  const flow = view.flow as unknown
  if (!isObject(flow) || !Array.isArray(flow.steps)) throw new DiagramFormatError(`View ${view.id} has an invalid flow`)
  if (view.name === undefined) throw new DiagramFormatError(`View ${view.id} is a flow without a name`)
  if (view.connections.length > 0) throw new DiagramFormatError(`The flow ${view.id} shows connections`)
  // Collaboration is said by no style (J97).
  if (flow.style !== undefined && flow.style !== 'sequence') throw new DiagramFormatError(`The flow ${view.id} has an unknown style`)
  const ids = new Set<string>()
  for (const step of flow.steps as unknown[]) {
    if (!isObject(step) || typeof step.id !== 'string' || step.id === '') throw new DiagramFormatError(`The flow ${view.id} has an invalid step`)
    if (ids.has(step.id)) throw new DiagramFormatError(`The flow ${view.id} has two steps with the id ${step.id}`)
    ids.add(step.id)
    const connection = typeof step.connection === 'string' ? connections.get(step.connection) : undefined
    if (!connection) throw new DiagramFormatError(`Step ${step.id} of ${view.id} goes along an unknown connection`)
    if (!isPlaced(view, connection.from) || !isPlaced(view, connection.to)) {
      throw new DiagramFormatError(`Step ${step.id} of ${view.id} has an end that is not on the flow`)
    }
    if (typeof step.text !== 'string' || step.text.trim() === '') throw new DiagramFormatError(`Step ${step.id} of ${view.id} has no text`)
    if (step.technology !== undefined && (typeof step.technology !== 'string' || step.technology.trim() === '')) {
      throw new DiagramFormatError(`Step ${step.id} of ${view.id} has an invalid technology`)
    }
    if (step.reverse !== undefined && step.reverse !== true) throw new DiagramFormatError(`Step ${step.id} of ${view.id} has an invalid way round`)
  }
}

function findView(ws: Workspace, viewId: string): View | undefined {
  return ws.views.find((v) => v.id === viewId)
}

/** An object and the objects it lives inside, nearest first. Empty for an unknown id. */
function ancestors(ws: Workspace, objectId: string | undefined): ModelObject[] {
  const chain: ModelObject[] = []
  for (let id = objectId; id !== undefined; ) {
    const object = objectById(ws, id)
    // Boxes inside each other are refused by `validateWorkspace`; here they only end the walk.
    if (!object || chain.includes(object)) break
    chain.push(object)
    id = object.parent
  }
  return chain
}

/**
 * Whether a card at `position` keeps the gap to every other card on the view. `except` is the
 * card being moved: it does not get in its own way, and brings its own size; a new card is `CARD`.
 */
function isFree(view: View, position: Point, except?: string, ofSize?: Size): boolean {
  // A note stuck on a card may lie anywhere.
  if (except !== undefined && stuckTo(view, except) !== undefined) return true
  const size = ofSize ?? (except === undefined ? CARD : cardSize(view, except))
  return isFreeOf(view, position, size, new Set(except === undefined ? [] : [except]))
}

/** Whether a card of a size at `position` keeps the gap to every card of the view but those `except`. */
function isFreeOf(view: View, position: Point, size: Size, except: ReadonlySet<string>): boolean {
  // A note stuck on a card is in nobody's way.
  return Object.keys(view.positions).every(
    (id) => except.has(id) || stuckTo(view, id) !== undefined || apart(position, size, view.positions[id]!, cardSize(view, id)),
  )
}

/**
 * What a sticky note is called: the first line of its text, without the marks of Markdown,
 * at most 80 characters. A note shows its text only; this names it in lists and the history.
 */
export function noteTitle(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find((l) => l !== '') ?? ''
  const plain = line
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain === '' ? 'Note' : plain.slice(0, 80)
}

/** Whether two cards neither overlap nor come closer than `CARD_GAP`. */
function apart(a: Point, aSize: Size, b: Point, bSize: Size): boolean {
  return (
    a.x >= b.x + bSize.width + CARD_GAP ||
    a.x + aSize.width + CARD_GAP <= b.x ||
    a.y >= b.y + bSize.height + CARD_GAP ||
    a.y + aSize.height + CARD_GAP <= b.y
  )
}

function isSize(value: unknown): value is Size {
  return (
    isObject(value) &&
    typeof value.width === 'number' &&
    typeof value.height === 'number' &&
    Number.isFinite(value.width) &&
    Number.isFinite(value.height) &&
    value.width > 0 &&
    value.height > 0
  )
}

/**
 * The first of the wanted places, counting up from `start`, that is free on the view: clear of its
 * cards, and of the frames of its groups (J79), which a card the model puts somewhere by itself
 * joins no more than a dragged one does (`groupFramesStayClear`).
 */
function firstFree(view: View, wanted: (index: number) => Point, start = 0, size?: Size): Point {
  const frames = view.groups?.length ? [...frameBoxes(view).values()] : []
  const card = size ?? CARD
  for (let index = start; ; index++) {
    const position = wanted(index)
    if (isFree(view, position, undefined, size) && frames.every((frame) => apart(position, card, frame, frame))) return position
  }
}

/** The place a new card is wanted at, if it is a place and free. */
function wantedPlace(view: View, at: Point | undefined, size?: Size): Point | undefined {
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return undefined
  return isFree(view, at, undefined, size) ? { x: at.x, y: at.y } : undefined
}

/** Put an object on a view: at the wanted places in turn, by default the grid, until one is free. */
function place(view: View, objectId: string, position?: Point, size?: Size): View {
  const free = position ?? firstFree(view, gridSlot, Object.keys(view.positions).length, size)
  const placed = { ...view, positions: { ...view.positions, [objectId]: free } }
  return size ? withSize(placed, objectId, size) : placed
}

/** Put a card on a view where it is wanted when that is free there, else on the first free slot of the grid. */
export function placeWanted(view: View, objectId: string, at?: Point, size?: Size): View {
  return place(view, objectId, at && isFree(view, at, undefined, size) ? at : undefined, size)
}

/**
 * `placeWanted` for many cards in turn, each seeing those before it, in one pass: the view is not
 * copied for each card (J180: an import of 6,000 cards took 10 s on the page's thread).
 */
export function placeEach(view: View, cards: readonly { id: string; at?: Point; size?: Size; asDrawn?: boolean }[]): View {
  if (cards.length === 0) return view
  const positions = { ...view.positions }
  const sizes: Record<string, Size> = { ...view.sizes }
  const { sizes: _sizes, ...rest } = view
  const work: View = { ...rest, positions, sizes }
  // The cards in the way of a new one, found by cells of the plane (as `isFree` would find them
  // among all): each card in the cells its box with the gap round it covers. A note stuck on a
  // card is in nobody's way.
  const near = new PlacedCards()
  for (const [id, at] of Object.entries(positions)) if (stuckTo(view, id) === undefined) near.put(id, at, cardSize(work, id))
  const free = (at: Point, size: Size) => near.around(at, size).every(([, otherAt, otherSize]) => apart(at, size, otherAt, otherSize))
  const frames = view.groups?.length ? [...frameBoxes(view).values()] : []
  let count = Object.keys(positions).length
  let sized = false
  for (const card of cards) {
    const size = card.size ?? CARD
    // Kept as drawn (J181): where the drawing has it, on another card too (an underline under its
    // text), and in the way of none.
    let to = card.at && (card.asDrawn === true || free(card.at, size)) ? card.at : undefined
    // As `firstFree`: the grid's slots from the count of cards on, clear of the cards and the frames.
    for (let index = count; to === undefined; index++) {
      const slot = gridSlot(index)
      if (free(slot, size) && frames.every((frame) => apart(slot, size, frame, frame))) to = slot
    }
    if (!Object.hasOwn(positions, card.id)) count++
    positions[card.id] = to
    if (card.size) {
      sized = true
      if (card.size.width === CARD.width && card.size.height === CARD.height) delete sizes[card.id]
      else put(sizes, card.id, { width: card.size.width, height: card.size.height })
    }
    if (stuckTo(view, card.id) === undefined && card.asDrawn !== true) near.put(card.id, to, cardSize(work, card.id))
  }
  // As `place` leaves it: the sizes last once a card brought one, and none when there are none.
  if (!sized) return { ...view, positions }
  return { ...rest, positions, ...(Object.keys(sizes).length > 0 && { sizes }) }
}

/** The cards of a view by cells of the plane, for `placeEach`: each where it is now, the one place it was before forgotten. */
class PlacedCards {
  private static readonly CELL = 256
  private readonly cells = new Map<string, Set<string>>()
  private readonly boxes = new Map<string, { at: Point; size: Size; keys: string[] }>()

  put(id: string, at: Point, size: Size) {
    for (const key of this.boxes.get(id)?.keys ?? []) this.cells.get(key)?.delete(id)
    const keys = this.keysOf(at, size)
    for (const key of keys) {
      let ids = this.cells.get(key)
      if (!ids) this.cells.set(key, (ids = new Set()))
      ids.add(id)
    }
    this.boxes.set(id, { at, size, keys })
  }

  /** The cards whose box with the gap round it meets a card of `size` at `at`, each once: its id, place and size. */
  around(at: Point, size: Size): [string, Point, Size][] {
    const found = new Set<string>()
    for (const key of this.keysOf(at, size)) for (const id of this.cells.get(key) ?? []) found.add(id)
    return [...found].map((id) => [id, this.boxes.get(id)!.at, this.boxes.get(id)!.size])
  }

  private keysOf(at: Point, size: Size): string[] {
    const cell = (value: number) => Math.floor(value / PlacedCards.CELL)
    const keys: string[] = []
    for (let x = cell(at.x - CARD_GAP); x <= cell(at.x + size.width + CARD_GAP); x++) {
      for (let y = cell(at.y - CARD_GAP); y <= cell(at.y + size.height + CARD_GAP); y++) keys.push(`${x},${y}`)
    }
    return keys
  }
}

/** A view with the size of one card set: kept only when it is not `CARD`. */
function withSize(view: View, objectId: string, size: Size): View {
  const { sizes: old, ...rest } = view
  const sizes = { ...old }
  if (size.width === CARD.width && size.height === CARD.height) delete sizes[objectId]
  else put(sizes, objectId, { width: size.width, height: size.height })
  return { ...rest, ...(Object.keys(sizes).length > 0 && { sizes }) }
}

function replaceView(ws: Workspace, view: View): View[] {
  return ws.views.map((v) => (v.id === view.id ? view : v))
}

// `hasOwn`, because an id such as `constructor` would otherwise be found on every object.
function isPlaced(view: View, objectId: string): boolean {
  return Object.hasOwn(view.positions, objectId)
}

/** The box a port or a sticky note is stuck on in a view, if on any. */
const stuckTo = (view: View, id: string): string | undefined => ownOf(view.attached, id)

function uniqueId(name: string, isTaken: (id: string) => boolean): string {
  let base = name.replace(/[^A-Za-z0-9_]/g, '') || 'element'
  if (/^[0-9]/.test(base)) base = `_${base}`
  let id = base
  // An id is a key of the views' records, and `__proto__` is no key of a plain object.
  for (let n = 2; isTaken(id) || id === '__proto__'; n++) id = `${base}${n}`
  return id
}

const COLUMNS = 4

function gridSlot(index: number): Point {
  return { x: 40 + (index % COLUMNS) * 320, y: 40 + Math.floor(index / COLUMNS) * 180 }
}

function withLabel(connection: Connection, label: string | undefined): Connection {
  const { label: _old, ...rest } = connection
  const trimmed = label?.trim()
  return trimmed ? { ...rest, label: trimmed } : rest
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A diagram's profiles (UML 15/15), when it has any. */
const withProfiles = (profiles: Diagram['profiles'] & object) => (profiles.length > 0 ? { profiles } : {})

/** The lines of each inline interaction among the boxes (J116, #42), by their ids in the diagram; nothing without one that has lines. */
function withInlineMessages(ws: Workspace, boxes: readonly ModelObject[], idOf: (id: string) => string): Pick<Diagram, 'inlineMessages'> {
  const nameOf = (id: string) => objectById(ws, id)?.name ?? id
  const named = (id: string | undefined) => (id !== undefined && ws.interactions && Object.hasOwn(ws.interactions, id) ? ws.interactions[id] : undefined)
  const lines = boxes.flatMap((box) => {
    if (box.uml?.metaclass !== 'Interaction') return []
    const said = inlineMessageLines(named(box.uml.interaction), nameOf)
    return said.length > 0 ? [[idOf(box.id), said] as const] : []
  })
  return lines.length > 0 ? { inlineMessages: Object.fromEntries(lines) } : {}
}

/**
 * The interactions the boxes of a view (an overview's nodes, J116) and the refs of the interaction
 * it draws name, and those their refs name in turn, each whole by its id (#42): named as the view
 * that draws it as a sequence diagram (else any view of it, else as it is first named), the boxes
 * of its lifelines by their ids in the diagram. One that is not there, or holds nothing, is left out.
 */
function withReferred(ws: Workspace, view: View, boxes: readonly ModelObject[], idOf: (id: string) => string): Pick<Diagram, 'referred'> {
  const all = ws.interactions ?? {}
  const there = (id: string) => (Object.hasOwn(all, id) ? all[id] : undefined)
  const firstNamed = new Map<string, string>()
  const name = (id: string, by: string) => {
    if (!firstNamed.has(id)) firstNamed.set(id, by)
  }
  const refsOf = (interaction: Interaction) => {
    for (const fragment of combinedFragments(interaction)) if (fragment.operator === 'ref' && fragment.interaction !== undefined) name(fragment.interaction, fragment.text ?? fragment.interaction)
  }
  for (const box of boxes) if (isInteractionNode(box.uml?.metaclass) && box.uml?.interaction !== undefined) name(box.uml.interaction, box.name)
  const own = view.interaction !== undefined && !isCommunicationView(view) ? there(view.interaction) : undefined
  if (own) refsOf(own)
  const referred: Record<string, ReferredInteraction> = {}
  // Those named in turn are named after the first ones, and taken up as they come.
  for (const [id, by] of firstNamed) {
    const interaction = there(id)
    if (!interaction || (interaction.lifelines.length === 0 && interaction.fragments.length === 0)) continue
    refsOf(interaction)
    referred[id] = {
      name: interactionName(ws, id) ?? by,
      boxes: interaction.lifelines.map(({ object }) => {
        const box = objectById(ws, object)
        return { id: idOf(object), kind: box?.kind ?? 'box', name: box?.name ?? object }
      }),
      interaction: interactionByIds(interaction, idOf),
    }
  }
  return Object.keys(referred).length > 0 ? { referred } : {}
}
