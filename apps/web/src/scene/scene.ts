import { SELF_MESSAGE, cardSize, diagramTitle, enclosingOf, framePorts, iconSetInWords, isCommunicationView, portPlace, portSide, stickyNotes, viewTitle, ownOf } from '@drillgram/model'
import type { BorderSide, BoxShape, DiagramLayout, DrawnBox, ElementKind, FillColour, LineColour, LineStyle, Point, SvgDrawing, SysmlConnection, SysmlElement, TableColumn, UmlConnection, UmlElement, Workspace } from '@drillgram/model'
import type { GroupStyleLook } from '../components/canvas/groupStyles'
import { elbow } from '../components/canvas/geometry'
import type { Box } from '../components/canvas/geometry'
import { toOutlines } from '../components/canvas/outlineEnds'
import { joins, routePath } from '../components/canvas/routePath'
import type { DiagramKey } from '../export/key'
import type { SceneInteraction } from './interactionDrawing'
import type { SceneTiming } from './timingDrawing'
import { cardsOfView } from './cards'
import type { CardsReader, ViewCard } from './cards'
import { boundaryLinesOf, frameLinesOf, outsideOf } from './frameLines'
import { boundaryOf, enclosureOf, framedOf, groupFramesOf, tethersOf } from './frames'
import type { CardBoxes, LabelSize, Routes } from './frames'
import { keyOfView, perspectiveFadedOf } from './key'
import { interactionEventsOf, interactionLaidOf, sequenceOfView, timingLaidOf } from './layouts'
import { linesOfView } from './lines'

// What a view shows, whole (#112): its cards, lines, frames, layouts and key, as the export draws
// it (export/svg.ts) and the canvas shows it. A plain function of the workspace, so that the core
// in Rust can be checked against it. What a platform works out comes in: the sizes of labels, and
// the routes the layout engine laid for the lines and for the lines to the frame.

/** A card, where it is on the diagram. */
export interface SceneCard {
  /** The box it shows, for a client that lets its cards be touched (#116); nothing drawn needs it. */
  id?: string
  x: number
  y: number
  width: number
  height: number
  name: string
  kind: ElementKind
  description?: string
  technology?: string
  external: boolean
  /** Names of its icons, in their order. */
  icons: readonly string[]
  /** Its outline, when it is not a plain rectangle (components/canvas/shapes.ts). */
  shape?: BoxShape
  /** The columns of a table, in their order. */
  columns?: readonly TableColumn[]
  /** The name of the card a sticky note is stuck on: it has a pin. */
  stuckOn?: string
  /** The colour the card is filled with; the light theme's card without (a sticky note: yellow). */
  fill?: FillColour
  /** A deployment node's instance count, without the "x" (J84). */
  instances?: string
  /** What runs inside a deployment node (J83), in the order its card names it: a small box each under its name (#63). */
  inside?: readonly string[]
  /** Under a perspective (J12): its tag of the perspective's group, a badge on its bottom edge. */
  perspective?: { group: string; tag: string; colour: LineColour }
  /** Faded: under a perspective it has no tag of its group. */
  faded?: boolean
  /** What it is in UML (issue #41): a classifier is drawn with its compartments, unless it has an outline. */
  uml?: UmlElement
  /**
   * What it is in SysML v2 (J140): drawn with its keyword, its corners and its compartments, unless
   * it has an outline or is drawn as a UML classifier; a port usage is a port.
   */
  sysml?: SysmlElement
  /** A UML port or a SysML port usage stuck on its box (J109, J140): the side of the box it stands on. */
  portSide?: BorderSide
  /** An inline interaction of an interaction overview (J116): a line per message, drawn in its frame. */
  inlineMessages?: readonly string[]
  // What only a live picture shows (picture.ts), from the card's data (cards.ts).
  /** It has a next level to open. */
  opens?: boolean
  /** How many boxes are inside it. */
  parts?: number
  /** Parts of it stand in its card, over it (SysML 4/10). */
  holds?: boolean
  /** Gathered from other workspaces (J99): their names. */
  linkedFrom?: string
  /** Kept as drawn (J181): its figures. */
  svg?: SvgDrawing
}

/** A connector, as the canvas draws it. */
export interface SceneConnector {
  /**
   * The line of the view it draws (`ViewLine`): its connection's id, or the name a lifted line or a
   * flow's has there. None for a message of a sequence or timing diagram and a line to the frame.
   */
  id?: string
  /** The SVG path of its line. */
  path: string
  /** The points it runs through, to know how far it reaches. */
  points: readonly Point[]
  label?: string
  /** The middle of its label. */
  labelAt?: Point
  /** It runs to the frame: no part of the opened object has this connection yet. Drawn red. */
  toFrame?: boolean
  /** The colour of its line and arrowhead; the usual grey without. */
  colour?: LineColour
  /** Dashed or dotted; solid without (J85). */
  line?: LineStyle
  /** It stands for the relationships of the parts of its ends, one level down (J18): drawn with `LIFTED_DASHES`. */
  lifted?: boolean
  /** What it is in UML (issue #41): its ends drawn as UML draws them, instead of the arrow. */
  uml?: UmlConnection
  /** What it is in SysML v2 (J140): its ends drawn as SysML draws them, instead of the arrow; UML's go first where it is both. */
  sysml?: SysmlConnection
}

/** A frame around some cards of the view (a group): its name and what it is stand on it. */
export interface SceneGroup {
  name: string
  /** What it is ("Deployment Node"), shown in brackets under the name. */
  type?: string
  /** How a cloud draws it (J77, canvas/groupStyles.ts); dashed and grey without. */
  style?: GroupStyleLook
  /** Its own colour (J86), over its style's. */
  colour?: LineColour
  /** How strongly its colour fills it, 0 to 100 (J86); its usual tint without. */
  opacity?: number
  x: number
  y: number
  width: number
  height: number
}

/** What the export draws: the open diagram. */
export interface Scene {
  /** What the drawing is titled: the diagram's type and scope (J93), "Container View: Online Shop". */
  title: string
  /** What the file is named after, when not the title: the view's short title, "Online Shop". */
  file?: string
  cards: readonly SceneCard[]
  connectors: readonly SceneConnector[]
  /** The frame around the parts of the object the diagram is about. */
  /** `tag`: what the frame says the box is, beside its name (`frameTag`): «part def», else "[Container]". */
  boundary?: { name: string; kind: ElementKind; tag?: string; instances?: string; x: number; y: number; width: number; height: number }
  /** The boundary of the box around the opened one (J96), around the frame and the cards of its other parts. */
  enclosing?: { name: string; kind: ElementKind; tag?: string; x: number; y: number; width: number; height: number }
  /** The frames around cards (groups), as the canvas draws them under the cards. */
  groups?: readonly SceneGroup[]
  /** The lines from each sticky note that is stuck on a card to that card. */
  tethers?: readonly { from: Point; to: Point }[]
  /** The names of what the view leaves off (J94): said in a note under the diagram. */
  leftOff?: readonly string[]
  /** A flow drawn as a sequence diagram (J97): the dashed line down from each participant. */
  lifelines?: readonly { x: number; top: number; bottom: number }[]
  /** A UML sequence diagram (J107): its fragments, activations and destroyed lifelines; its lifelines and messages as a flow's sequence has them. */
  interaction?: SceneInteraction
  /** A UML timing diagram (J115): its bands, constraints and time axis; its cards and messages as cards and connectors. */
  timing?: SceneTiming
  /** What the key lists: only what is on the diagram (export/key.ts). */
  key: DiagramKey
  /** What the entries of the key mean, by their IDs (J92): the workspace's words. */
  meanings?: Readonly<Record<string, string>>
  /**
   * The workspace's custom icons (#104), by their whole names: the sanitised picture, and its set,
   * licence and author in words, which the file names in its `<metadata>` for each one it draws.
   */
  customIcons?: Readonly<Record<string, { svg: string; credit: string }>>
}

/** What a view's scene is made from besides the workspace and the view. */
export interface SceneInput {
  /** What the reader leaves out and looks through: hidden tags, notes, a perspective (J12). */
  reader: CardsReader
  /** The size of a line's label as the platform draws it. */
  labelSize: LabelSize
  /** The routes the layout engine laid for the view's lines, by line. */
  routes: Routes
  /** The routes it laid for the lines to the frame of the opened box, by their keys. */
  frameRoutes: Routes
  /** How many decisions are about each box (J101). */
  decisions: ReadonlyMap<string, number>
  /** The title of an icon by its name, as the icon library has it. */
  iconTitle: (name: string) => string
  /** How wide an icon's picture is for its height; none said: a square. */
  iconRatio?: (name: string) => number | undefined
  /** The workspace is locked or its past is viewed (J66, J149): a card offers no change then. */
  locked?: boolean
}

/** The points a message of a sequence diagram (J107) runs through: one to itself a loop. */
export function messagePoints(message: { direction: 'left' | 'right' | 'self'; x1: number; x2: number; y: number }): Point[] {
  return message.direction === 'self'
    ? [
        { x: message.x1, y: message.y },
        { x: message.x1 + SELF_MESSAGE.width, y: message.y },
        { x: message.x1 + SELF_MESSAGE.width, y: message.y + SELF_MESSAGE.height },
        { x: message.x1, y: message.y + SELF_MESSAGE.height },
      ]
    : [
        { x: message.x1, y: message.y },
        { x: message.x2, y: message.y },
      ]
}

/** The middle of a label's box. */
const middleOf = (box: { x: number; y: number; width: number; height: number }): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/**
 * The cards of the view where they stand: those of its box's own ports put on its frame (J109),
 * on the side they stand nearest. The frame itself does not go round them.
 */
export function cardsOnFrame(ws: Workspace, viewId: string, cards: readonly ViewCard[], frame: Box | undefined, sequence: boolean): ViewCard[] {
  const view = ws.views.find((v) => v.id === viewId)!
  if (!frame || sequence) return [...cards]
  const places = new Map<string, { at: Point; side: BorderSide }>()
  for (const id of framePorts(ws, viewId)) {
    const wanted = ownOf(view.positions, id)
    if (!wanted) continue
    const size = cardSize(view, id)
    const at = portPlace(frame, size, wanted)
    places.set(id, { at, side: portSide(frame, { ...at, ...size }) })
  }
  return cards.map((card) => {
    const place = places.get(card.id)
    return place ? { ...card, position: { ...place.at }, data: { ...card.data, portSide: place.side } } : card
  })
}

/** The boxes of cards by id, where they stand. */
export const boxesOf = (cards: readonly ViewCard[]): CardBoxes => new Map(cards.map((card) => [card.id, { ...card.position, width: card.width, height: card.height }]))

/**
 * What a view is drawn from, before it is drawn (`sceneOfView`) or written by the ids of the
 * workspace (`drawnViewOf`): its cards where they stand, its lines' courses, its frames and layouts.
 */
export function viewPartsOf(ws: Workspace, viewId: string, input: SceneInput) {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) throw new Error(`sceneOfView: no view ${viewId}`)
  const { reader, labelSize, routes } = input
  const sequence = sequenceOfView(ws, viewId, labelSize)
  const interaction = interactionLaidOf(ws, viewId, labelSize)
  const timing = timingLaidOf(ws, viewId, labelSize)
  const events = interactionEventsOf(ws, viewId, interaction)
  const hidden = reader.hidden
  const laidCards = cardsOfView(ws, viewId, reader, { sequence: sequence?.cards, interaction: interaction?.cards, timing: timing?.cards }, input.locked ?? false)
  const lines = linesOfView(ws, viewId, hidden)
  // The frame goes round the cards inside it, not its ports, which then stand on it.
  const frame = boundaryOf(ws, viewId, boxesOf(laidCards), lines, routes, labelSize, sequence)
  const cards = cardsOnFrame(ws, viewId, laidCards, frame, sequence !== undefined)
  const boxes = boxesOf(cards)
  const shapes = new Map(cards.map((card) => [card.id, card.data.shape]))
  const enclosure = enclosureOf(ws, viewId, frame, boxes)
  const groups = groupFramesOf(view, Object.fromEntries(boxes), stickyNotes(ws))
  const frameLines = frame ? boundaryLinesOf(frame, outsideOf(ws, viewId, boxes), frameLinesOf(ws, viewId, cards, lines), input.frameRoutes, labelSize) : []
  // As the canvas draws a line: along its route where it still joins its cards, else with one bend, to their outlines.
  const courses = lines.flatMap((line) => {
    const [from, to] = [boxes.get(line.from), boxes.get(line.to)]
    if (!from || !to) return []
    const drawn = routes.get(line.id)
    const routed = drawn !== undefined && joins(drawn.route, from, to)
    const points = toOutlines(routed ? drawn.route : elbow(from, to), { ...from, shape: shapes.get(line.from) }, { ...to, shape: shapes.get(line.to) })
    return [{ line, points, corner: routed ? drawn.labelAt : undefined }]
  })
  const key = keyOfView({
    cards,
    lines,
    flow: view.flow !== undefined,
    communication: isCommunicationView(view),
    sequence,
    interaction,
    timing,
    events,
    boundary: frame,
    toFrame: frameLines.length > 0,
    enclosure,
    groups,
    decisions: input.decisions,
    iconTitle: input.iconTitle,
    perspective: reader.perspective,
  })
  return { view, sequence, interaction, timing, events, cards, lines, frame, boxes, enclosure, groups, frameLines, courses, key }
}

/** What the key of the view lists (J92): what the canvas's key and an agent read (`read_diagram`). */
export function keyOfScene(ws: Workspace, viewId: string, input: SceneInput): DiagramKey {
  return viewPartsOf(ws, viewId, input).key
}

/**
 * What the view `viewId` of `ws` draws, by the ids of the workspace (#42): every card, the frame of
 * the opened box and the box around it, the frames of the groups, every line as `sceneOfView`
 * draws it; a sequence diagram's lifelines, messages and fragments. XMI writes it as UML's diagram
 * interchange.
 */
export function drawnViewOf(ws: Workspace, viewId: string, input: SceneInput): DiagramLayout {
  const { view, cards, boxes: cardBoxes, frame, enclosure, groups, courses, frameLines, interaction: laid } = viewPartsOf(ws, viewId, input)
  const size = ({ x, y, width, height }: Box): DrawnBox => ({ x, y, width, height })
  const boxes: Record<string, DrawnBox> = Object.fromEntries(cards.map((card) => [card.id, size(cardBoxes.get(card.id)!)]))
  const about = framedOf(ws, viewId)?.about
  if (about && frame) boxes[about.id] = size(frame)
  const around = enclosure && enclosingOf(ws, viewId)
  if (around && enclosure) boxes[around.box.id] = size(enclosure)
  for (const group of groups) boxes[group.id] = size(group)
  const placed = (id: string) => Object.hasOwn(view.positions, id)
  const lines = [
    ...courses.filter(({ line }) => placed(line.from) && placed(line.to)).map(({ line, points }) => ({ from: line.from, to: line.to, points })),
    ...(about ? frameLines.map((line) => ({ from: line.inwards ? line.other : about.id, to: line.inwards ? about.id : line.other, points: [...line.points] })) : []),
  ]
  if (!laid) return { boxes, lines }
  return {
    boxes,
    lines,
    lifelines: Object.fromEntries(
      laid.lifelines.flatMap((lifeline) => {
        const head = ownOf(laid.cards, lifeline.id)
        return head ? [[lifeline.id, { x: head.x, y: head.y, width: head.width, height: Math.max(head.height, lifeline.bottom - head.y) }]] : []
      }),
    ),
    messages: Object.fromEntries(laid.messages.map((message) => [message.id, messagePoints(message)])),
    fragments: Object.fromEntries(laid.fragments.map((fragment) => [fragment.id, size(fragment.box)])),
  }
}

/** The parts of a view (`viewPartsOf`). */
export type ViewParts = ReturnType<typeof viewPartsOf>

/** The view `viewId` of `ws` as the export draws it, `ws` with that view opened. */
export const sceneOfView = (ws: Workspace, viewId: string, input: SceneInput): Scene => sceneOfParts(ws, viewId, input, viewPartsOf(ws, viewId, input))

/** The lines from the view's sticky notes to what they are stuck on (J69), each with its note. */
export const tethersOfParts = (ws: Workspace, viewId: string, input: SceneInput, { boxes, lines }: ViewParts) => (input.reader.notesHidden ? [] : tethersOf(ws, viewId, boxes, lines, input.routes))

/** The scene of a view from its parts: its cards, connectors, tethers and groups in the parts' own order. */
export function sceneOfParts(ws: Workspace, viewId: string, input: SceneInput, parts: ViewParts): Scene {
  const { reader, labelSize } = input
  const { view, sequence, interaction, timing, events, cards, lines, enclosure, groups, frame, frameLines, courses, key } = parts
  const faded = perspectiveFadedOf(cards, reader.perspective)

  const connectors = courses.map(({ line, points, corner }): SceneConnector => {
    const path = routePath(points)
    const labelAt = corner && line.label ? middleOf({ ...corner, ...labelSize(line.label) }) : { x: path.labelX, y: path.labelY }
    return { id: line.id, path: path.path, points, label: line.label, labelAt, ...(line.colour && { colour: line.colour }), ...(line.line && { line: line.line }), ...(line.lifted && { lifted: true }), ...(line.uml && { uml: line.uml }), ...(line.sysml && { sysml: line.sysml }) }
  })
  for (const message of sequence?.messages ?? []) {
    connectors.push({
      path: `M ${message.x1} ${message.y} H ${message.x2}`,
      points: [
        { x: message.x1, y: message.y },
        { x: message.x2, y: message.y },
      ],
      label: message.label,
      labelAt: middleOf(message.labelBox),
      ...(message.reply && { line: 'dashed' as const }),
    })
  }
  // A UML sequence diagram's messages (J107): a reply and a create dashed; one to itself a loop.
  for (const message of interaction?.messages ?? []) {
    const points = messagePoints(message)
    connectors.push({
      path: `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')}`,
      points,
      label: message.text,
      labelAt: middleOf(message.labelBox),
      ...((message.kind === 'reply' || message.kind === 'create') && { line: 'dashed' as const }),
    })
  }
  // A UML timing diagram's messages (J115): at their times, from line to line; a reply and a create dashed.
  for (const message of timing?.messages ?? []) {
    connectors.push({
      path: `M ${message.points.map((p) => `${p.x} ${p.y}`).join(' L ')}`,
      points: message.points,
      label: message.text,
      labelAt: middleOf(message.labelBox),
      ...((message.kind === 'reply' || message.kind === 'create') && { line: 'dashed' as const }),
    })
  }
  for (const line of frameLines) connectors.push({ path: line.path, points: [], label: line.label || undefined, labelAt: { x: line.labelX, y: line.labelY }, toFrame: true })

  const names = new Map(ws.model.objects.map((object) => [object.id, object.name]))
  return {
    title: diagramTitle(ws, viewId),
    file: viewTitle(ws, viewId),
    cards: cards.map((card) => ({ id: card.id, ...card.position, width: card.width, height: card.height, ...card.data, ...(faded.has(card.id) && { faded: true }) })),
    // What the view leaves off (J94).
    ...((view.leftOff?.length ?? 0) > 0 && { leftOff: view.leftOff!.map((id) => names.get(id) ?? id) }),
    // The workspace's own icons (#104), with whose they are.
    ...(ws.iconSets?.length && {
      customIcons: Object.fromEntries(ws.iconSets.flatMap((set) => Object.entries(set.icons).map(([name, svg]) => [`${set.prefix}:${name}`, { svg, credit: iconSetInWords(set) }]))),
    }),
    connectors,
    tethers: tethersOfParts(ws, viewId, input, parts).map(({ from, to }) => ({ from, to })),
    ...(sequence && { lifelines: sequence.lifelines.map(({ x, top, bottom }) => ({ x, top, bottom })) }),
    ...(interaction && {
      lifelines: interaction.lifelines.map(({ x, top, bottom }) => ({ x, top, bottom })),
      interaction: {
        fragments: interaction.fragments,
        activations: interaction.activations,
        destroyed: interaction.lifelines.filter((l) => l.destroyed).map((l) => ({ x: l.x, y: l.bottom })),
        events: events.map(({ x, y, name }) => ({ x, y, name })),
      },
    }),
    ...(timing && { timing: { bands: timing.bands, constraints: timing.constraints, axis: timing.axis } }),
    boundary: frame,
    ...(enclosure && { enclosing: { name: enclosure.name, kind: enclosure.kind, tag: enclosure.tag, x: enclosure.x, y: enclosure.y, width: enclosure.width, height: enclosure.height } }),
    // Outer frames first (`groupFramesOf` keeps that order), so the export draws them under the frames in them.
    groups: groups.map(({ name, type, style, colour, opacity, x, y, width, height }) => ({
      name,
      ...(type && { type }),
      ...(style && { style }),
      ...(colour && { colour }),
      ...(opacity !== undefined && { opacity }),
      x,
      y,
      width,
      height,
    })),
    // The picture draws classifiers and the ends of UML relationships as the canvas does (issue #41).
    key: { ...key, decisions: undefined, relationships: lines.some((line) => !line.uml) && view.flow === undefined },
    meanings: ws.key?.meanings ?? {},
  }
}
