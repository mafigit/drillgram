import type { C4Level } from '../index'
import { isViewNotation, umlConnectionProblem, umlElementProblem } from '../uml/model'
import type { UmlConnection, UmlElement, ViewNotation } from '../uml/model'
import { interactionProblem } from '../uml/interaction'
import type { Interaction } from '../uml/interaction'
import type { UmlProfile } from '../uml/profile'
import type { CommunicationOutline } from '../uml/communicationText'
import { sysmlConnectionProblem, sysmlElementProblem, sysmlSourceProblem } from '../sysml/model'
import { sysmlDiagramViewsProblem } from '../sysml/viewData'
import { svgDrawingProblem } from './svgDrawing'
import { colourAsHex } from './cssColours'
import type { SvgDrawing } from './svgDrawing'
import type { SysmlDiagramView } from '../sysml/viewData'
import type { SysmlConnection, SysmlElement, SysmlSource } from '../sysml/model'

/**
 * The shape of an object. `box` is the plain shape of the Basic library; `person` to `component`
 * and `infrastructureNode` are the C4 library's elements (c4model.com); `code` is an element of
 * code, as on C4's code diagrams (a class, an interface, a function, a table): its `technology`
 * says what it is and in which language ("Go struct"). An infrastructure node (DNS, a load
 * balancer, a firewall) belongs on deployment diagrams: nothing puts one on a diagram by itself
 * (see `syncView` in workspace.ts). A deployment node (a server, a virtual machine, a Docker
 * container) is a box of deployment diagrams too, opened like any other: inside it stand its own
 * nodes and the containers deployed in it (J83).
 */
export const ELEMENT_KINDS = ['box', 'person', 'softwareSystem', 'container', 'component', 'code', 'infrastructureNode', 'deploymentNode'] as const
export type ElementKind = (typeof ELEMENT_KINDS)[number]

/**
 * The outlines a box can have instead of a plain rectangle: what flowcharts and architecture
 * drawings use to say what a thing is (a database is a cylinder, a queue a lying one, a decision
 * a diamond). The geometry is our own: no shape library was copied.
 */
export const BOX_SHAPES = [
  'cylinder',
  'queue',
  'document',
  'hexagon',
  'diamond',
  'circle',
  'stadium',
  'parallelogram',
  'cloud',
  'subroutine',
  // What D2 has beyond those.
  'page',
  'folder',
  'step',
  'callout',
  'storedData',
  'text',
  // What a Mermaid flowchart has beyond those.
  'leanLeft',
  'trapezoid',
  'invTrapezoid',
  'odd',
  'doubleCircle',
  'card',
  'delay',
  'disk',
  'display',
  'divided',
  'triangle',
  'flippedTriangle',
  'internalStorage',
  'linedDocument',
  'linedProcess',
  'loopLimit',
  'manualInput',
  'documents',
  'processes',
  'paperTape',
  'taggedDocument',
  'taggedProcess',
  'brace',
  'braceRight',
  'braces',
  'bang',
  'browser',
  'bucket',
  'console',
  'dataStore',
  // What Miro's shape panel has beyond those.
  'star',
  'pentagon',
  'octagon',
  'cross',
  'arrowRight',
  'arrowLeft',
  'arrowBoth',
  'tag',
  'circlePlus',
  'circleCross',
  'filledCircle',
  'offPage',
  'hourglass',
  'bolt',
  'magneticTape',
  'bracket',
  'speechBubble',
  // A table of a database: its columns stand in it, one to a row (`columns`).
  'table',
  // A note to stick on another shape: it then goes where that shape goes (`View.attached`).
  'stickyNote',
  // What a network drawing is made of: the devices, each with its sign (arrows, bricks, waves).
  'router',
  'switch',
  'layer3Switch',
  'firewall',
  'server',
  'loadBalancer',
  'networkStorage',
  'accessPoint',
  'antenna',
  'workstation',
  'laptop',
  'mobile',
  'printer',
  // A box that is its icon, large, with its name under it: how a cloud's services are drawn.
  'icon',
  // The pseudostates of a UML state machine (J105) that no other library has: a final state's
  // bull's eye, the bar of a fork or a join, a history's H in a circle, the small circles of the
  // entry and exit points, the cross of a terminate.
  'finalState',
  'bar',
  'shallowHistory',
  'deepHistory',
  'entryPoint',
  'exitPoint',
  'terminate',
  // UML's 3D box (J110): a node of a deployment diagram, an execution environment.
  'cube',
  // Hardware with software of its own (a smart lock, a sensor): a casing with a chip on top.
  'device',
] as const
export type BoxShape = (typeof BOX_SHAPES)[number]

export function isBoxShape(value: unknown): value is BoxShape {
  return typeof value === 'string' && (BOX_SHAPES as readonly string[]).includes(value)
}

/**
 * How a frame around cards (a group of a view) can be drawn besides the plain dashed one: as a
 * cloud draws its frames, a VPC, a subnet, a namespace. Its colour, line and icon are the app's
 * to draw (apps/web canvas/groupStyles.ts); the model keeps only which one.
 */
export const GROUP_STYLES = [
  'awsCloud',
  'awsAccount',
  'awsRegion',
  'awsAvailabilityZone',
  'awsVpc',
  'awsPublicSubnet',
  'awsPrivateSubnet',
  'awsSecurityGroup',
  'awsAutoScalingGroup',
  'awsCorporateDataCenter',
  'gcpProject',
  'gcpRegion',
  'gcpZone',
  'gcpVpc',
  'gcpSubnet',
  'azureSubscription',
  'azureResourceGroup',
  'azureRegion',
  'azureVnet',
  'azureSubnet',
  'k8sCluster',
  'k8sNamespace',
  'k8sNode',
  // UML's frames on an activity (activity.ts): a partition (swimlane), an interruptible region.
  'umlPartition',
  'umlInterruptibleRegion',
] as const
export type GroupStyle = (typeof GROUP_STYLES)[number]

export function isGroupStyle(value: unknown): value is GroupStyle {
  return typeof value === 'string' && (GROUP_STYLES as readonly string[]).includes(value)
}

/**
 * The colours a connection can have. A name, not a value: each theme draws it in its own tone
 * (`--line-<name>` in the app's stylesheet), so a red line is readable on a light and a dark
 * ground alike.
 */
export const LINE_COLOURS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const
export type LineColour = (typeof LINE_COLOURS)[number]

export function isLineColour(value: unknown): value is LineColour {
  return typeof value === 'string' && (LINE_COLOURS as readonly string[]).includes(value)
}

/**
 * How a connection's line can be drawn besides solid (C4, the book's chapter 10: for example solid
 * for synchronous, dashed for asynchronous, said on the key). Solid is none of them (J85).
 */
export const LINE_STYLES = ['dashed', 'dotted'] as const
export type LineStyle = (typeof LINE_STYLES)[number]

export function isLineStyle(value: unknown): value is LineStyle {
  return typeof value === 'string' && (LINE_STYLES as readonly string[]).includes(value)
}

/** How long the instance count of a deployment node may be: "1..10", "3", "N" (J84). */
export const MAX_INSTANCES = 20

/**
 * An instance count as a deployment node keeps it: a few characters on one line, no bracket (D2
 * writes it after the bracket of the kind), trimmed; `undefined` for anything else.
 */
export function tidyInstances(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed !== '' && trimmed.length <= MAX_INSTANCES && !/[\r\n\[\]]/.test(trimmed) ? trimmed : undefined
}

/** Each colour as a value, for what needs one: a file (D2, the SVG export). The light theme's. */
export const LINE_COLOUR_HEX: Record<LineColour, string> = {
  red: '#dc2626',
  orange: '#ea580c',
  yellow: '#ca8a04',
  green: '#16a34a',
  teal: '#0d9488',
  blue: '#2563eb',
  purple: '#9333ea',
  pink: '#db2777',
}

/**
 * Hue (0 to 360), how strong the colour is (0: a grey) and how light (0 black, 1 white) of `#rgb`
 * or `#rrggbb`, with an alpha after it or not (`#rgba`, `#rrggbbaa`); none for a colour that is
 * not there (an alpha of 0).
 */
function hueOf(hex: string): { hue: number; strength: number; light: number; tint: boolean } | undefined {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/i.exec(hex)
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(hex)
  const parts = short ? short.slice(1).map((c) => (c === undefined ? c : c + c)) : long?.slice(1)
  if (!parts) return undefined
  if (parts[3] !== undefined && parseInt(parts[3], 16) === 0) return undefined
  const [r, g, b] = parts.slice(0, 3).map((part) => parseInt(part!, 16) / 255) as [number, number, number]
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  const light = (max + min) / 2
  if (max === min) return { hue: 0, strength: 0, light, tint: false }
  const hue = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4
  // A light colour is a tint of its hue where its saturation (HSL's, which mixing with white keeps)
  // is high and its hue can be seen at all: sky-100 is pale blue, slate-200 a grey.
  const saturation = (max - min) / (1 - Math.abs(2 * light - 1))
  const tint = saturation >= 0.5 && max - min >= 0.04
  return { hue: (hue * 60 + 360) % 360, strength: max === 0 ? 0 : (max - min) / max, light, tint }
}

const hueApart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))

/**
 * The colour of ours nearest to one a file gives: one of our names, or a value (`#rgb`,
 * `#rrggbb`, a name of CSS, `rgb()`), by its hue. A grey, black or white, or what is no colour, is none.
 */
export function nearestLineColour(colour: string): LineColour | undefined {
  const said = colour.trim().toLowerCase()
  if (isLineColour(said)) return said
  const found = hueOf(colourAsHex(said))
  if (!found || found.strength < 0.25) return undefined
  return [...LINE_COLOURS].sort((a, b) => hueApart(hueOf(LINE_COLOUR_HEX[a])!.hue, found.hue) - hueApart(hueOf(LINE_COLOUR_HEX[b])!.hue, found.hue))[0]
}

/** The colours a card can be filled with: light, for dark ink on them. A sticky note is yellow without one. */
export const FILL_COLOURS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'grey'] as const
export type FillColour = (typeof FILL_COLOURS)[number]

export function isFillColour(value: unknown): value is FillColour {
  return typeof value === 'string' && (FILL_COLOURS as readonly string[]).includes(value)
}

/** Each colour of paper as a value, for a file (the SVG export) and the canvas: light, for dark ink on it. */
export const FILL_COLOUR_HEX: Record<FillColour, string> = {
  yellow: '#fee685',
  orange: '#fed7aa',
  red: '#fecaca',
  pink: '#fbcfe8',
  purple: '#e9d5ff',
  blue: '#bfdbfe',
  teal: '#99f6e4',
  green: '#bbf7d0',
  grey: '#e5e7eb',
}

/**
 * The paper of ours nearest to a fill a file gives (`#rgb`, `#rrggbb`, with an alpha or not, a
 * name of CSS, `rgb()`, or one of our names), by its hue: what a drawing tool fills a shape with (Excalidraw, Miro). White,
 * a colour that is not there (`transparent`, an alpha of 0) or what is no colour is none; a grey
 * or black is grey; a pale tint (sky-100, honeydew) the colour it is a tint of.
 */
export function nearestFillColour(colour: string): FillColour | undefined {
  const said = colour.trim().toLowerCase()
  if (isFillColour(said)) return said
  const found = hueOf(colourAsHex(said))
  if (!found) return undefined
  if (found.strength < 0.12 && !found.tint) return found.light > 0.96 ? undefined : 'grey'
  const hued = FILL_COLOURS.filter((name) => name !== 'grey')
  return [...hued].sort((a, b) => hueApart(hueOf(FILL_COLOUR_HEX[a])!.hue, found.hue) - hueApart(hueOf(FILL_COLOUR_HEX[b])!.hue, found.hue))[0]
}

/** What a column of a table is for its table: its key, a pointer to another table, or unique. */
export const COLUMN_KEYS = ['primary', 'foreign', 'unique'] as const
export type ColumnKey = (typeof COLUMN_KEYS)[number]

/** A column of a table (a box with the shape `table`): its name, and what it holds. */
export interface TableColumn {
  name: string
  /** As the database says it: `uuid`, `varchar(80)`. */
  type?: string
  key?: ColumnKey
}

/** What is wrong with the columns of a table, in words; nothing when they are columns. */
export function columnsProblem(columns: unknown): string | undefined {
  if (!Array.isArray(columns)) return 'its columns are no list'
  for (const column of columns as unknown[]) {
    if (typeof column !== 'object' || column === null) return 'a column is no column'
    const { name, type, key } = column as Record<string, unknown>
    if (typeof name !== 'string' || name.trim() === '') return 'a column has no name'
    if (type !== undefined && (typeof type !== 'string' || type.trim() === '')) return `the column ${name} has an empty type`
    if (key !== undefined && !(COLUMN_KEYS as readonly unknown[]).includes(key)) return `the column ${name} has an unknown key: ${String(key)}`
  }
  return undefined
}

/** The kinds that take one of these shapes: a person and a piece of code are drawn their own way. */
export function canHaveShape(kind: ElementKind): boolean {
  return kind !== 'person' && kind !== 'code'
}

/** Where a box or a relationship of a gathered landscape came from: a workspace and its own id there. */
export interface SourceLink {
  /** The id of the source workspace. */
  workspace: string
  /** Its name, when it was last gathered: "Payments team". */
  workspaceName: string
  /**
   * The id of the box in the source workspace; for a relationship, the ids of its ends there,
   * `from>to` (one relationship per pair of boxes and direction is gathered).
   */
  id: string
  /** A box the source holds as not its own (C4's external): another source may own it. */
  external?: true
}

/** What is wrong with the links of a box or a relationship, in words; nothing when they are links. */
export function sourcesProblem(sources: unknown): string | undefined {
  if (!Array.isArray(sources) || sources.length === 0) return 'its sources are no list'
  for (const link of sources as unknown[]) {
    if (typeof link !== 'object' || link === null) return 'a source is no link'
    const { workspace, workspaceName, id, external } = link as Record<string, unknown>
    if (typeof workspace !== 'string' || workspace === '' || typeof workspaceName !== 'string' || typeof id !== 'string' || id === '') {
      return 'a source names no workspace or no id'
    }
    if (external !== undefined && external !== true) return 'a source says external other than true'
  }
  return undefined
}

/** Optional strings are either absent or non-empty, never `''`. */
export interface DiagramElement {
  /** Matches `/^[A-Za-z_][A-Za-z0-9_]*$/`. */
  id: string
  kind: ElementKind
  name: string
  description?: string
  /** Containers, components and code elements only. */
  technology?: string
  /** `true` only when set; never `external: false`. */
  external?: boolean
  /** Its outline, when it is not a plain rectangle. Not for a person or a piece of code. */
  shape?: BoxShape
  /** The columns of a table, in their order. Only with the shape `table`. */
  columns?: TableColumn[]
  /**
   * The id of the element of the diagram this one stands inside, as a node in a subgraph of a
   * flowchart. Absent for one that stands on the diagram itself. The text formats the app writes
   * (Mermaid C4, D2) have one frame only, the `boundary`, and never set it.
   */
  inside?: string
  /**
   * The name of the region of the element it stands `inside` that it stands in: a region of a
   * composite state (J105), a frame on the view inside that state. Only with `inside`.
   */
  region?: string
  /**
   * The id of the element a sticky note is stuck on, which it goes along with, or a UML port on
   * the border of (J109). Only on a sticky note or a port, and never on a sticky note.
   */
  attachedTo?: string
  /** The colour its card is filled with; the theme's card without (a sticky note: yellow). */
  fill?: FillColour
  /**
   * The names of the icons on its card (`ModelObject.icons`). Only SysML v2 text keeps them
   * (SysML 3/10, its package at the end); the other formats leave them out. Absent when it has none.
   */
  icons?: string[]
  /**
   * How many instances a deployment node runs, as C4 writes it after "x" ("1..10", J84).
   * Deployment nodes only; as `tidyInstances` keeps it.
   */
  instances?: string
  /** What it is in UML, when it is a UML element too: a class, an interface (packages/model/src/uml). */
  uml?: UmlElement
  /** What it is in SysML v2, when it is a SysML element too: a part def, a port (packages/model/src/sysml). Independent of `uml`. */
  sysml?: SysmlElement
  /**
   * On the view inside it: whether the box it stands in is drawn as a boundary around that view's
   * frame (`View.enclosing`, J96; "Draw … around it"). Absent: as the kind of that box says. Only
   * SysML v2 text keeps it (SysML 3/10, the layout of that view); the other formats leave it out.
   */
  viewEnclosing?: boolean
  /**
   * Its figures as a drawing has them, where an import had no shape of ours for them (J181):
   * its card shows them, marked, until it is converted to a shape of ours ("Change kind…"),
   * which drops them. Only Drillgram's own files keep them; the other formats leave them out.
   */
  svg?: SvgDrawing
  /**
   * Its text was written in a drawing (an import of Excalidraw, draw.io or Miro, J180): far out,
   * its card shows its description small, as the drawing does, where text of ours waits for the
   * room to be read (J98). Only Drillgram's own files keep it; the other formats leave it out.
   */
  drawnText?: true
}

export interface Relationship {
  from: string
  to: string
  label?: string
  technology?: string
  /** The colour of its line; the theme's usual grey without. */
  colour?: LineColour
  /** Dashed or dotted; solid without (J85). */
  line?: LineStyle
  /** What it is in UML, when it is a UML relationship too: an association, a generalization. */
  uml?: UmlConnection
  /** What it is in SysML v2, when it is a SysML relationship too: a specialization, a redefinition. */
  sysml?: SysmlConnection
  /**
   * The OCL constraints on it (#42), by the ids of their elements: notes with the metaclass
   * Constraint. In the workspace each names its connection (`uml.connection`); a diagram has no ids
   * of relationships, so the relationship names them.
   */
  constraints?: string[]
  /**
   * The messages along it on a communication diagram (J112, #43), in their order: each its number
   * by nesting and its text, `back` when it goes from `to` to `from`. What a writer draws as a
   * graph (D2, a Mermaid flowchart): a line each way. Only written: read back, those lines and the
   * comment of `Diagram.communication` give `Diagram.interaction` (#44).
   */
  messages?: LinkedMessage[]
}

/** A message along a link of a communication diagram, as `Relationship.messages` lists it. */
export interface LinkedMessage {
  number: string
  text: string
  back?: true
}

/**
 * The object a Container or Component diagram is about, drawn as a frame around its parts (C4's
 * boundary). It is no element of the diagram, but a relationship may run to or from it.
 */
export interface Boundary {
  /** Matches `ELEMENT_ID` and is no element's id. */
  id: string
  kind: 'softwareSystem' | 'container'
  name: string
  /** Ids of the elements inside the frame, in the order of `elements`. */
  members: string[]
  /**
   * What the frame's box is in UML (a package, a component, a state): what XMI writes it as, so that
   * what the view holds is nested in it. Only XMI writes and reads it.
   */
  uml?: UmlElement
}

/** The format-neutral C4 diagram that every `DiagramFormat` converts to and from. */
export interface Diagram {
  level: C4Level
  title?: string
  elements: DiagramElement[]
  relationships: Relationship[]
  boundary?: Boundary
  /**
   * The box the boundary's object stands in, drawn as a boundary around the boundary and the
   * elements of its other parts (`members`, J96: a software system around its container on a
   * Component diagram). Only with a `boundary`; no relationship runs to or from it.
   */
  enclosing?: Boundary
  /** The notation of the view it was written from (a UML class diagram): the dialect a format writes it in. */
  notation?: ViewNotation
  /** A sequence diagram's interaction (J107): its lifelines and messages by the ids of the elements. */
  interaction?: Interaction
  /**
   * A communication diagram's interaction beyond what its lines say (#44): its lifelines in order,
   * each message by its number with its kind and operation, the fragments around them
   * (`uml/communicationText.ts`). Written by D2 and Mermaid in a comment; read back, they give the
   * diagram its `interaction`. Absent on any other diagram.
   */
  communication?: CommunicationOutline
  /**
   * An interaction overview's inline interactions (J116, #42): by the id of each such node, a line
   * per message of the interaction it names, as its frame shows them (`inlineMessageLines`). Only
   * written (PlantUML); no format reads them back. Absent when the diagram has none.
   */
  inlineMessages?: Record<string, string[]>
  /**
   * The interactions the diagram's nodes (an interaction overview's, J116) and refs (J107) name, by
   * the ids they name them by, each whole (#42), and those their refs name in turn: what XMI writes
   * of them, so that a node or a ref refers to a complete interaction, and reads back. Absent when
   * the diagram names none that has lifelines or fragments.
   */
  referred?: Record<string, ReferredInteraction>
  /**
   * The frames of the view around some of its elements (its groups), outer frames first: what a
   * writer of a notation needs of them (an activity's partitions and interruptible regions).
   * Written by the notations' writers; D2 reads them back too (#44). Absent when the view has none.
   */
  frames?: DiagramFrame[]
  /**
   * The profiles (UML 15/15) the diagram shows or whose stereotypes its boxes have, read from the
   * workspace (`profilesShown`): what XMI writes of them. Only written; no format reads them back.
   */
  profiles?: UmlProfile[]
  /**
   * Where the view draws what is on it (#42), as the canvas does: what XMI writes as UML's diagram
   * interchange (UMLDI). Only written; reading XMI gives the places of the boxes beside the diagram
   * (`XmiRead.places`). Absent unless the editor gives it (`diagramOfView` with what is drawn).
   */
  layout?: DiagramLayout
  /**
   * The SysML v2 text the diagram was read from (SysML 2/10), as it was, with what stands at its top
   * and is no box: the import keeps it on the workspace (`Workspace.sysmlSources`), and its boxes
   * name it (`SysmlElement.origin`). Absent on any other diagram.
   */
  sysmlSource?: SysmlSource
  /**
   * The SysML views it shows beside itself (SysML 8/10): SysML v2's `view`s, each the boxes it
   * exposes, where it draws them and what the text says of it beyond them. Absent when there are none.
   */
  sysmlViews?: SysmlDiagramView[]
}

/** A card or a frame as drawn: its top-left corner and its size, in the pixels of the diagram. */
export interface DrawnBox {
  x: number
  y: number
  width: number
  height: number
}

/** A point of a line as drawn. */
export interface DrawnPoint {
  x: number
  y: number
}

/** Where the view draws its boxes and lines (`Diagram.layout`). */
export interface DiagramLayout {
  /** Each box by its id: an element, the boundary, the box around it, a frame of `frames`. */
  boxes: Record<string, DrawnBox>
  /** The lines as drawn, each between the boxes of its ends, from outline to outline. A relationship of no line here runs from the middle of one box towards the other's. */
  lines: { from: string; to: string; points: DrawnPoint[] }[]
  /** A sequence diagram (J107): each lifeline, its head and its line down, by its box's id. */
  lifelines?: Record<string, DrawnBox>
  /** A sequence diagram's messages, by their ids in the interaction: the line each is drawn along. */
  messages?: Record<string, DrawnPoint[]>
  /** A sequence diagram's combined fragments and refs, by their ids in the interaction. */
  fragments?: Record<string, DrawnBox>
}

/**
 * An interaction a diagram names (`Diagram.referred`, #42): its name (that of the view that draws
 * it), the boxes of its lifelines, which need not be on the diagram, and what happens in it by
 * their ids.
 */
export interface ReferredInteraction {
  name: string
  /** The notation of the view that draws it, when not a UML sequence diagram: a SysML sequence view (SysML 7/10). */
  notation?: ViewNotation
  /** The element of the diagram it belongs to, by its id: the view that draws it is a view of that box (SysML 7/10). */
  owner?: string
  boxes: { id: string; kind: ElementKind; name: string }[]
  interaction: Interaction
}

/** A frame of a view around elements of its diagram (a group of the view). */
export interface DiagramFrame {
  id: string
  name: string
  style?: GroupStyle
  /** The colour of its line, name and fill (J86); its style's or grey without. Read from a drawing (Excalidraw); no format writes it. */
  colour?: LineColour
  /** The frame it stands in. */
  parent?: string
  /** Ids of the elements it holds itself, in the order of `elements`. */
  members: string[]
}

export class DiagramFormatError extends Error {
  constructor(
    message: string,
    /** 1-based line of the input that caused the error, when parsing. */
    readonly line?: number,
  ) {
    super(message)
    this.name = 'DiagramFormatError'
  }
}

export const ELEMENT_ID = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Whether an element is a port, which a box's border holds (J109). */
const isPortOf = (element: DiagramElement): boolean => element.uml?.metaclass === 'Port' || element.sysml?.metaclass === 'PortUsage'

/**
 * The ports of a diagram stuck on a box that stands in or on them, each on its own way out: such a
 * port would be a part of itself, for a port is a part of what it is stuck on.
 */
export function portsOnThemselves(elements: readonly DiagramElement[]): ReadonlySet<string> {
  const found = new Set<string>()
  const ports = elements.filter((element) => element.attachedTo !== undefined && isPortOf(element))
  if (ports.length === 0) return found
  const byId = new Map(elements.map((element) => [element.id, element]))
  const around = (id: string): string | undefined => {
    const element = byId.get(id)
    return element && (element.inside ?? (isPortOf(element) ? element.attachedTo : undefined))
  }
  for (const port of ports) {
    const passed = new Set<string>()
    for (let at = port.attachedTo; at !== undefined && !passed.has(at); at = around(at)) {
      if (at === port.id) found.add(port.id)
      passed.add(at)
    }
  }
  return found
}

/**
 * A diagram brought in earlier, as a log holds it, without its ports' hold on a box that stands in
 * or on them: readers made such diagrams before 2026-12-23. The ports stand on nothing then, and
 * all that came in with them is still there.
 */
export function withPortsFreed(diagram: Diagram): Diagram {
  const circling = portsOnThemselves(diagram.elements)
  if (circling.size === 0) return diagram
  return { ...diagram, elements: diagram.elements.map((element) => (circling.has(element.id) ? { ...element, attachedTo: undefined } : element)) }
}

export function validateDiagram(diagram: Diagram): void {
  const ids = new Set<string>()
  for (const element of diagram.elements) {
    if (!ELEMENT_ID.test(element.id)) {
      throw new DiagramFormatError(`Invalid element id: ${JSON.stringify(element.id)}`)
    }
    if (ids.has(element.id)) {
      throw new DiagramFormatError(`Duplicate element id: ${element.id}`)
    }
    ids.add(element.id)
    if (
      element.technology !== undefined &&
      (element.kind === 'person' || element.kind === 'softwareSystem' || element.kind === 'box')
    ) {
      throw new DiagramFormatError(`A ${element.kind} has no technology: ${element.id}`)
    }
  }
  for (const element of diagram.elements) {
    if (element.shape === undefined) continue
    if (!isBoxShape(element.shape)) throw new DiagramFormatError(`Element ${element.id} has an unknown shape: ${String(element.shape)}`)
    if (!canHaveShape(element.kind)) throw new DiagramFormatError(`A ${element.kind} has no shape of its own to choose: ${element.id}`)
  }
  for (const element of diagram.elements) {
    if (element.columns === undefined) continue
    if (element.shape !== 'table') throw new DiagramFormatError(`Element ${element.id} has columns but is no table`)
    const problem = columnsProblem(element.columns)
    if (problem) throw new DiagramFormatError(`Element ${element.id}: ${problem}`)
  }
  for (const element of diagram.elements) {
    if (element.inside === undefined) continue
    if (!ids.has(element.inside)) throw new DiagramFormatError(`Element ${element.id} stands inside an unknown element: ${String(element.inside)}`)
    // Inside itself by no way round.
    const above = new Set([element.id])
    for (let at: string | undefined = element.inside; at !== undefined; at = diagram.elements.find((e) => e.id === at)?.inside) {
      if (above.has(at)) throw new DiagramFormatError(`Element ${element.id} stands inside itself`)
      above.add(at)
    }
  }
  for (const element of diagram.elements) {
    if (element.viewEnclosing !== undefined && typeof element.viewEnclosing !== 'boolean') throw new DiagramFormatError(`Element ${element.id} has a switch of the box around its view that is no yes or no`)
    if (element.region === undefined) continue
    if (element.inside === undefined) throw new DiagramFormatError(`Element ${element.id} stands in a region but inside no element`)
    if (typeof element.region !== 'string' || element.region.trim() === '') throw new DiagramFormatError(`Element ${element.id} stands in a region without a name`)
  }
  for (const element of diagram.elements) {
    if (element.instances === undefined) continue
    if (element.kind !== 'deploymentNode') throw new DiagramFormatError(`Only a deployment node has instances: ${element.id}`)
    if (tidyInstances(element.instances) !== element.instances) {
      throw new DiagramFormatError(`Element ${element.id} has instances that are not a short count: ${JSON.stringify(element.instances)}`)
    }
  }
  for (const element of diagram.elements) {
    if (element.fill === undefined) continue
    if (!isFillColour(element.fill)) throw new DiagramFormatError(`Element ${element.id} has an unknown fill: ${String(element.fill)}`)
  }
  for (const element of diagram.elements) {
    if (element.drawnText !== undefined && element.drawnText !== true) throw new DiagramFormatError(`Element ${element.id} says whether its text is a drawing's with no true: ${String(element.drawnText)}`)
  }
  for (const element of diagram.elements) {
    if (element.svg === undefined) continue
    const problem = svgDrawingProblem(element.svg)
    if (problem !== undefined) throw new DiagramFormatError(`Element ${element.id}: ${problem}`)
  }
  for (const element of diagram.elements) {
    if (element.icons === undefined) continue
    if (!Array.isArray(element.icons) || element.icons.some((icon) => typeof icon !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(icon))) {
      throw new DiagramFormatError(`Element ${element.id} has icons that are no names of icons`)
    }
  }
  const circling = portsOnThemselves(diagram.elements)
  for (const element of diagram.elements) {
    if (element.attachedTo === undefined) continue
    const on = diagram.elements.find((other) => other.id === element.attachedTo)
    // A sticky note, or a UML port on its box's border (J109).
    if (element.shape !== 'stickyNote' && element.uml?.metaclass !== 'Port' && element.sysml?.metaclass !== 'PortUsage') throw new DiagramFormatError(`Element ${element.id} is stuck on another but is no sticky note or port`)
    if (!on || on === element) throw new DiagramFormatError(`Sticky note ${element.id} is stuck on an unknown element: ${String(element.attachedTo)}`)
    if (on.shape === 'stickyNote') throw new DiagramFormatError(`Sticky note ${element.id} is stuck on another sticky note`)
    if (circling.has(element.id)) throw new DiagramFormatError(`Port ${element.id} is stuck on an element that stands in or on it: ${on.id}`)
  }
  for (const element of diagram.elements) {
    if (element.uml === undefined) continue
    const problem = umlElementProblem(element.uml)
    if (problem) throw new DiagramFormatError(`Element ${element.id}: ${problem}`)
    // A diagram names a constraint's relationship there (#42): it has no ids of relationships.
    if (element.uml.connection !== undefined) throw new DiagramFormatError(`Element ${element.id} names a connection: its relationship names it instead`)
  }
  for (const element of diagram.elements) {
    if (element.sysml === undefined) continue
    const problem = sysmlElementProblem(element.sysml)
    if (problem) throw new DiagramFormatError(`Element ${element.id}: ${problem} (SysML)`)
  }
  if (diagram.sysmlSource !== undefined) {
    const problem = sysmlSourceProblem(diagram.sysmlSource)
    if (problem) throw new DiagramFormatError(`${problem[0]!.toUpperCase()}${problem.slice(1)}`)
  }
  const viewProblem = sysmlDiagramViewsProblem(diagram.sysmlViews, new Set(diagram.elements.map((element) => element.id)))
  if (viewProblem) throw new DiagramFormatError(viewProblem)
  const constraining = new Set<string>()
  for (const relationship of diagram.relationships) {
    if (relationship.constraints === undefined) continue
    if (!Array.isArray(relationship.constraints) || relationship.constraints.length === 0) {
      throw new DiagramFormatError(`The relationship ${relationship.from} -> ${relationship.to} has invalid constraints`)
    }
    for (const id of relationship.constraints) {
      const note = diagram.elements.find((element) => element.id === id)
      if (note?.uml?.metaclass !== 'Constraint') throw new DiagramFormatError(`The relationship ${relationship.from} -> ${relationship.to} names a constraint it has not: ${String(id)}`)
      if (constraining.has(id)) throw new DiagramFormatError(`The constraint ${id} is on two relationships`)
      constraining.add(id)
    }
  }
  if (diagram.notation !== undefined && !isViewNotation(diagram.notation)) {
    throw new DiagramFormatError(`Unknown notation: ${String(diagram.notation)}`)
  }
  if (diagram.interaction !== undefined) {
    const problem = interactionProblem(diagram.interaction, ids)
    if (problem) throw new DiagramFormatError(`The interaction ${problem}`)
  }
  for (const [id, referred] of Object.entries(diagram.referred ?? {})) {
    const boxes = new Set<string>()
    for (const box of referred.boxes) {
      if (!ELEMENT_ID.test(box.id) || boxes.has(box.id) || !(ELEMENT_KINDS as readonly string[]).includes(box.kind)) {
        throw new DiagramFormatError(`The interaction ${id} has an invalid box: ${JSON.stringify(box.id)}`)
      }
      boxes.add(box.id)
    }
    const problem = interactionProblem(referred.interaction, boxes)
    if (problem) throw new DiagramFormatError(`The interaction ${id} ${problem}`)
    if (referred.notation !== undefined && !isViewNotation(referred.notation)) throw new DiagramFormatError(`The interaction ${id} has an unknown notation: ${String(referred.notation)}`)
    if (referred.owner !== undefined && !ids.has(referred.owner)) throw new DiagramFormatError(`The interaction ${id} belongs to an element it has not: ${String(referred.owner)}`)
  }
  const boundary = diagram.boundary
  if (boundary) {
    if (!ELEMENT_ID.test(boundary.id)) {
      throw new DiagramFormatError(`Invalid boundary id: ${JSON.stringify(boundary.id)}`)
    }
    if (ids.has(boundary.id)) throw new DiagramFormatError(`The boundary has an element's id: ${boundary.id}`)
    if (boundary.kind !== 'softwareSystem' && boundary.kind !== 'container') {
      throw new DiagramFormatError(`A boundary is a software system or a container, not a ${boundary.kind}`)
    }
    const inOrder = diagram.elements.map((element) => element.id).filter((id) => boundary.members.includes(id))
    if (inOrder.length !== boundary.members.length || inOrder.some((id, i) => boundary.members[i] !== id)) {
      throw new DiagramFormatError('The members of the boundary are known elements, each once, in the order of the elements')
    }
    if (boundary.uml !== undefined) {
      const problem = umlElementProblem(boundary.uml)
      if (problem) throw new DiagramFormatError(`The boundary ${boundary.id}: ${problem}`)
    }
  }
  const enclosing = diagram.enclosing
  if (enclosing) {
    if (!boundary) throw new DiagramFormatError('A boundary around (enclosing) needs a boundary inside it')
    if (!ELEMENT_ID.test(enclosing.id) || ids.has(enclosing.id) || enclosing.id === boundary.id) {
      throw new DiagramFormatError(`Invalid id of the boundary around (enclosing): ${JSON.stringify(enclosing.id)}`)
    }
    if (enclosing.kind !== 'softwareSystem' && enclosing.kind !== 'container') {
      throw new DiagramFormatError(`A boundary around (enclosing) is a software system or a container, not a ${enclosing.kind}`)
    }
    const inOrder = diagram.elements.map((element) => element.id).filter((id) => enclosing.members.includes(id))
    if (
      inOrder.length !== enclosing.members.length ||
      inOrder.some((id, i) => enclosing.members[i] !== id) ||
      enclosing.members.some((id) => boundary.members.includes(id))
    ) {
      throw new DiagramFormatError('The members of the boundary around (enclosing) are known elements outside the boundary, each once, in the order of the elements')
    }
    if (enclosing.uml !== undefined) {
      const problem = umlElementProblem(enclosing.uml)
      if (problem) throw new DiagramFormatError(`The boundary around ${enclosing.id}: ${problem}`)
    }
  }
  for (const frame of diagram.frames ?? []) {
    if (frame.style !== undefined && !isGroupStyle(frame.style)) throw new DiagramFormatError(`Frame ${frame.id} has an unknown style: ${String(frame.style)}`)
    if (frame.colour !== undefined && !isLineColour(frame.colour)) throw new DiagramFormatError(`Frame ${frame.id} has an unknown colour: ${String(frame.colour)}`)
    if (frame.parent !== undefined && !diagram.frames!.some((other) => other.id === frame.parent)) throw new DiagramFormatError(`Frame ${frame.id} stands in an unknown frame`)
    if (frame.members.some((id) => !ids.has(id))) throw new DiagramFormatError(`Frame ${frame.id} holds an unknown element`)
  }
  const ends = new Set([...ids, ...(boundary ? [boundary.id] : [])])
  if (enclosing && diagram.relationships.some((r) => r.from === enclosing.id || r.to === enclosing.id)) {
    throw new DiagramFormatError('No relationship runs to or from the boundary around (enclosing)')
  }
  for (const relationship of diagram.relationships) {
    if (relationship.colour !== undefined && !isLineColour(relationship.colour)) {
      throw new DiagramFormatError(`Relationship ${relationship.from} -> ${relationship.to} has an unknown colour: ${String(relationship.colour)}`)
    }
    if (relationship.line !== undefined && !isLineStyle(relationship.line)) {
      throw new DiagramFormatError(`Relationship ${relationship.from} -> ${relationship.to} has an unknown line: ${String(relationship.line)}`)
    }
    if (relationship.uml !== undefined) {
      const problem = umlConnectionProblem(relationship.uml)
      if (problem) throw new DiagramFormatError(`Relationship ${relationship.from} -> ${relationship.to}: ${problem}`)
    }
    if (relationship.sysml !== undefined) {
      const problem = sysmlConnectionProblem(relationship.sysml)
      if (problem) throw new DiagramFormatError(`Relationship ${relationship.from} -> ${relationship.to}: ${problem} (SysML)`)
    }
    for (const end of [relationship.from, relationship.to]) {
      if (!ends.has(end)) {
        throw new DiagramFormatError(
          `Relationship ${relationship.from} -> ${relationship.to} refers to an unknown element: ${end}`,
        )
      }
    }
  }
}
