import { enclosingOf, isCommunicationView, isControlNode, isPort, vertexSize } from '@drillgram/model'
import type { BorderSide, Point, Workspace } from '@drillgram/model'
import { drawnAsClassifier, drawnAsObject } from '../components/canvas/umlForm'
import { drawnAsSysml, sysmlCorners } from '../components/canvas/sysmlForm'
import type { Arrowhead, DisplayItem, Measure } from './display'
import { FRAME_LINE, boundary, cardItems, connector, creditsOf, enclosingFrame, groupFill, groupFrame, lifelineItem, tetherItems } from './drawing'
import type { FarLabelInput } from '../components/canvas/labelPlaces'
import { reaches } from './changes'
import { FarPlaces, UNLIT } from './farPlaces'
import type { Lit, Sight } from './farPlaces'
import { framedOf } from './frames'
import { interactionItems } from './interactionDrawing'
import { token } from './items'
import { cardAs, farAt, levelAt, pieceAt } from './levels'
import type { Drawing, DrawingOptions } from './items'
import type { SceneCard, SceneConnector, SceneInput, ViewParts } from './scene'
import { messagePoints, sceneOfParts, tethersOfParts, viewPartsOf } from './scene'
import { MONO, SANS, UNDER_MIDDLE } from './text'
import { timingItems } from './timingDrawing'

// The picture of a view a live canvas is painted from (#116, #119): the display list's items
// (drawing.ts), in the view's own coordinates, in pieces. A piece is what one thing of the view
// draws, a card, a line, a frame, with its id, what it is, its name for who does not see it, the
// room it takes and where it is taken hold of: what a painter needs to change one thing alone, and
// what a press, a pointer, a selection or a reader of the page finds. The core in Rust gives the
// same (packages/core src/display/picture.rs). The title, the key and what is left off are the
// page's own, as on the canvas today.

/** What a piece of a picture belongs to. */
export type PieceOf =
  /** The boundary of the box around the opened one, and the opened one's frame. */
  | 'enclosing'
  | 'frame'
  | 'group'
  /** The fill of a group that has one: under all the rest, where its frame and name are over the cards. */
  | 'groupFill'
  /** A sequence diagram's: a combined fragment, a lifeline, an activation on it, its cross, an event occurrence. */
  | 'fragment'
  | 'lifeline'
  | 'activation'
  | 'destroyed'
  | 'event'
  /** A timing diagram's: a band, a constraint, the axis, a point where a state changes. */
  | 'timeline'
  | 'constraint'
  | 'axis'
  | 'stateChange'
  | 'line'
  /** A line to the frame of the opened box. */
  | 'frameLine'
  | 'message'
  /** The line from a sticky note to what it is stuck on. */
  | 'tether'
  | 'card'
  | 'port'
  | 'note'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** What one thing of a view draws. */
export interface Piece {
  /** Its own in the picture, and the same after a change: "card:shop", "line:c3". */
  id: string
  of: PieceOf
  /** The id in the workspace of what it draws: a box's, a connection's, a message's; the card's of a line to the frame, the lifeline's of what stands on one. */
  thing?: string
  /** What it is called, for who does not see it: "Shop", "Customer to Shop: Buys from". */
  name?: string
  /** All the room it paints, or a little more. */
  box: Box
  /** The box itself, without what stands out of it: a card's, a frame's, a group's. */
  rect?: Box
  /** The sides of a card a line is drawn from by hand. */
  handles?: readonly BorderSide[]
  /** Under a perspective it has no tag of its group (J12). */
  faded?: true
  /** What more it is, for a reader to find it by (the journeys, a test). */
  data?: Readonly<Record<string, string>>
  /**
   * How it is drawn, where that is another way than near (levels.ts): of one piece the same means
   * drawn the same, so that a zoom has only that painted anew which it draws another way.
   */
  as?: string
  /** It says that in a moment and not all of it yet: who has it painted leaves it as it is till then. */
  soon?: true
  /** What it paints, from back to front. */
  items: readonly DisplayItem[]
}

/** A view as a live canvas paints it. */
export interface Picture {
  title: string
  /** The custom icons it may draw, whose they are and under what licence (#104). */
  credits: readonly string[]
  /** The arrowheads its lines end in. */
  arrowheads: readonly Arrowhead[]
  /** From back to front. */
  pieces: readonly Piece[]
}

/** How far a line's ends, its arrow, a diamond, a triangle, reach out of its points. */
const ENDS = 20
/** Half a line's width, and a hair for what is rounded. */
const EDGE = 2
/** How far a note's shadow reaches out of it, at its foot. */
const NOTE_SHADE = 7

class Extent {
  left = Infinity
  top = Infinity
  right = -Infinity
  bottom = -Infinity

  add(x: number, y: number, width = 0, height = 0, more = 0): this {
    this.left = Math.min(this.left, x - more)
    this.top = Math.min(this.top, y - more)
    this.right = Math.max(this.right, x + width + more)
    this.bottom = Math.max(this.bottom, y + height + more)
    return this
  }

  get box(): Box {
    return { x: this.left, y: this.top, width: this.right - this.left, height: this.bottom - this.top }
  }
}

/** The CSS font an item is drawn in, as it is measured: upright, a slanted face being as wide. */
const fontOf = (font: Extract<DisplayItem, { type: 'text' }>['font']) => `${font.weight ?? 400} ${font.size}px ${font.family === 'mono' ? MONO : SANS}`

/**
 * The items with the width of each run of text, and each on its baseline: where the middle of a
 * font's letters is, every browser and platform says for itself.
 */
function measured(items: readonly DisplayItem[], measure: Measure): DisplayItem[] {
  return items.map((item) => {
    if (item.type === 'group') return { ...item, items: measured(item.items, measure) }
    if (item.type !== 'text') return item
    const { middle, ...text } = item
    return { ...text, y: middle ? item.y + UNDER_MIDDLE * item.font.size : item.y, width: item.width ?? measure(item.text, fontOf(item.font)) }
  })
}

/**
 * What items take of the plane, but for their paths, which their piece's own room holds: a
 * painter would have to read a path to know. `at` and `scale`: where the group they are in stands.
 */
function reach(items: readonly DisplayItem[], extent: Extent, at: Point = { x: 0, y: 0 }, scale = 1): Extent {
  const add = (x: number, y: number, width: number, height: number, more = EDGE) => extent.add(at.x + x * scale, at.y + y * scale, width * scale, height * scale, more)
  for (const item of items) {
    if (item.type === 'rect' || item.type === 'image') add(item.x, item.y, item.width, item.height)
    else if (item.type === 'circle') add(item.cx - item.r, item.cy - item.r, 2 * item.r, 2 * item.r)
    else if (item.type === 'line') add(Math.min(item.x1, item.x2), Math.min(item.y1, item.y2), Math.abs(item.x2 - item.x1), Math.abs(item.y2 - item.y1))
    else if (item.type === 'shape') add(item.at.x, item.at.y, 24 * item.scale, 24 * item.scale)
    else if (item.type === 'text') {
      const width = item.width ?? 0
      const left = item.anchor === 'end' ? item.x - width : item.anchor === 'middle' ? item.x - width / 2 : item.x
      add(left, item.y - 1.1 * item.font.size, width, 1.5 * item.font.size)
    } else if (item.type === 'group') {
      const from = { x: at.x + (item.at?.x ?? 0) * scale, y: at.y + (item.at?.y ?? 0) * scale }
      // What is cut off is not painted.
      const inside: readonly DisplayItem[] = item.clip ? [{ type: 'rect', ...item.clip }] : item.items
      reach(inside, extent, from, scale * (item.scale ?? 1))
    }
  }
  return extent
}

/** A card's look, for who looks for one: what `data-` says of it on the canvas. */
function cardData(card: SceneCard): Record<string, string> {
  const fill = card.fill ?? (card.shape === 'stickyNote' ? 'yellow' : undefined)
  const sysml = !isPort(card) && !drawnAsClassifier(card) && !drawnAsObject(card) && drawnAsSysml(card) ? (sysmlCorners(card.sysml!) ?? 'other') : undefined
  return {
    'card-name': card.name,
    ...(fill && { fill }),
    ...(sysml && { sysml }),
    ...(card.holds && { container: 'true' }),
    ...(card.svg && { drawn: 'true' }),
    ...(card.shape && { shape: card.shape }),
  }
}

/** The pieces of a picture put together, each with an id of its own, its texts measured and its room. */
class Pieces {
  readonly pieces: Piece[] = []
  private readonly taken = new Set<string>()

  constructor(private readonly measure: Measure) {}

  /** Puts it over the others: the id it has. */
  add(made: Omit<Piece, 'box'> & { room: Extent }): string {
    let own = made.id
    for (let i = 2; this.taken.has(own); i++) own = `${made.id} ${i}`
    this.taken.add(own)
    const { room, items, ...piece } = made
    this.pieces.push({ ...piece, id: own, ...this.sized(items, room) })
    return own
  }

  /** Items with their texts measured, and all the room they take, `room` at the least. */
  sized(items: readonly DisplayItem[], room: Extent): Pick<Piece, 'box' | 'items'> {
    const drawn = measured(items, this.measure)
    return { box: reach(drawn, room).box, items: drawn }
  }
}

const roomOf = (box: Box, more = EDGE) => new Extent().add(box.x, box.y, box.width, box.height, more)
const boxOf = ({ x, y, width, height }: Box): Box => ({ x, y, width, height })
function roomAlong(points: readonly Point[], more: number): Extent {
  const extent = new Extent()
  for (const point of points) extent.add(point.x, point.y, 0, 0, more)
  return extent
}

/** The arrowheads items end in, each once, in the order they come. */
function arrowheadsIn(pieces: readonly Piece[]): Arrowhead[] {
  const found = new Map<string, Arrowhead>()
  for (const { items } of pieces) for (const item of items) if (item.type === 'path' && item.end) found.set(JSON.stringify(item.end), item.end)
  return [...found.values()]
}

/** A message's arrow as UML draws it: filled for a call and what destroys, open for the rest. */
function withHead(items: DisplayItem[], open: boolean): DisplayItem[] {
  return open ? items.map((item) => (item.type === 'path' && item.end ? { ...item, end: { ...item.end, head: 'open' as const } } : item)) : items
}

/** A view's picture that can be drawn for another zoom too (levels.ts). */
export interface LiveView extends Picture {
  /** Goes to a zoom (farPlaces.ts, `goTo`): no label is placed for it yet. */
  goTo(zoom: number, sight?: Sight, lit?: Lit): void
  /** Places so many more labels, all without a number: the pieces of their lines as they are drawn now, and whether there are more to place. */
  place(count?: number): { pieces: Piece[]; more: boolean }
  /** A piece as it is drawn where the picture went to last: the very same where that is as near. */
  at(piece: Piece): Piece
  /** Those in a part of the view. */
  within(area: Box): Piece[]
  /** Lights lines at a zoom, and gives the pieces that are drawn another way for that, or for others that were lit before. */
  light(lit: Lit, zoom: number): Piece[]
}

/** How far a card's signs and a frame's name reach out of what they have near, px of the diagram: a badge under a long name. */
const FURTHER = 96

/** The view `viewId` of `ws` as a live canvas paints it, `ws` with that view opened. */
export function pictureOfView(ws: Workspace, viewId: string, input: SceneInput, given: Omit<DrawingOptions, 'live'>): Picture {
  const { title, credits, arrowheads, pieces } = liveViewOf(ws, viewId, input, given)
  return { title, credits, arrowheads, pieces }
}

/** The same, with what it is drawn from for as long as it is shown. */
export const liveViewOf = (...of: Parameters<typeof liveViewInPieces>): LiveView => whole(liveViewInPieces(...of))

/** Something that is made some of it at a time, however long there is between: what it gives last. */
export type Making<T> = Generator<undefined, T, undefined>

/** All that is still to be made of it, in one go. */
export function whole<T>(making: Making<T>): T {
  for (;;) {
    const { done, value } = making.next()
    if (done) return value
  }
}

/** So many cards are drawn at a time: with the texts on them, the most there is to a picture. */
export const CARDS_AT_A_TIME = 150

/** The same, some of it at a time: a large view all at once holds the page. */
export function* liveViewInPieces(ws: Workspace, viewId: string, input: SceneInput, given: Omit<DrawingOptions, 'live'>): Making<LiveView> {
  const parts = viewPartsOf(ws, viewId, input)
  const scene = sceneOfParts(ws, viewId, input, parts)
  const drawing: Drawing = { icons: new Set(), ...given, live: { iconTitle: input.iconTitle, iconRatio: input.iconRatio } }
  const made = new Pieces(drawing.measure)
  const objects = new Map(ws.model.objects.map((object) => [object.id, object.name]))
  const nameOf = (id: string) => objects.get(id) ?? id
  const { measure } = drawing
  yield

  // As the canvas has them: the fills of groups, the lines, the cards; over those its layer of
  // frames, with their names, and of diagrams; over all of it sticky notes and ports (`ViewCard.zIndex`).
  scene.groups!.forEach((group, i) => {
    const { id } = parts.groups[i]!
    const fill = groupFill(group)
    if (fill) made.add({ id: `groupFill:${id}`, of: 'groupFill', thing: id, room: roomOf(group), items: [fill] })
  })
  const connectors = connectorsOf(parts, scene.connectors, nameOf, drawing)
  /** The lines by their pieces, each with its connector. */
  const lineOf = new Map<string, SceneConnector>()
  connectors.lines.forEach((one, i) => lineOf.set(made.add(one), scene.connectors[i]!))
  const cards: Made[] = []
  for (const [at, card] of scene.cards.entries()) {
    if (at % CARDS_AT_A_TIME === 0) yield
    cards.push(cardPiece(card, parts.cards[at]!.id, input, drawing))
  }
  yield
  const isOver = (at: number) => (parts.cards[at]!.zIndex ?? 0) > 1000
  cards.forEach((one, at) => isOver(at) || made.add(one))
  for (const tether of tethersOfParts(ws, viewId, input, parts)) made.add({ id: `tether:${tether.note}`, of: 'tether', thing: tether.note, room: roomAlong([tether.from, tether.to], EDGE), items: tetherItems(tether) })
  scene.groups!.forEach((group, i) => {
    const { id, style } = parts.groups[i]!
    made.add({
      id: `group:${id}`,
      of: 'group',
      thing: id,
      name: `Group ${group.name}`,
      room: roomOf(group),
      rect: boxOf(group),
      data: { name: group.name, ...(style && { style: style.id }), ...(group.colour && { colour: group.colour }) },
      items: [groupFrame(group, drawing)],
    })
  })
  if (scene.enclosing) {
    const around = enclosingOf(ws, viewId)?.box.id
    made.add({ id: 'enclosing', of: 'enclosing', ...(around !== undefined && { thing: around }), name: scene.enclosing.name, room: roomOf(scene.enclosing), rect: boxOf(scene.enclosing), items: [enclosingFrame(scene.enclosing, measure, FRAME_LINE)] })
  }
  if (scene.boundary) {
    const about = framedOf(ws, viewId)?.about.id
    made.add({ id: 'frame', of: 'frame', ...(about !== undefined && { thing: about }), name: scene.boundary.name, room: roomOf(scene.boundary), rect: boxOf(scene.boundary), items: boundary(scene.boundary, measure, FRAME_LINE) })
  }
  addDiagram(made, parts, scene.interaction && interactionItems(scene.interaction, measure), scene.timing && timingItems(scene.timing, true), nameOf)

  connectors.messages.forEach((one) => made.add(one))
  for (const band of parts.timing?.bands ?? [])
    for (const change of band.changes)
      made.add({
        id: `stateChange:${change.id}`,
        of: 'stateChange',
        thing: change.id,
        name: `State ${change.state} of ${nameOf(band.id)} at ${change.at}`,
        room: new Extent(),
        items: [{ type: 'circle', cx: change.x, cy: change.y, r: 5, fill: token('canvas'), stroke: token('foreground'), strokeWidth: 2 }],
      })
  const onFrame = connectors.frameLines.map((one) => made.add(one))
  onFrame.forEach((id, i) => lineOf.set(id, scene.connectors.at(i - onFrame.length)!))
  cards.forEach((one, at) => isOver(at) && made.add(one))
  yield
  const { pieces } = made
  const cardOf = new Map(scene.cards.map((card, at) => [`card:${parts.cards[at]!.id}`, card]))
  const groupOf = new Map(parts.groups.map(({ id }, at) => [`group:${id}`, at]))
  const inPicture = new Map(pieces.map((piece) => [piece.id, piece]))
  const places = new FarPlaces(scene, parts, labelsOf(lineOf, onFrame, parts), parts.view.flow !== undefined || isCommunicationView(parts.view), measure)
  let [level, far] = [levelAt(1), farAt(1)]
  /** The pieces drawn anew for this step of the zoom, as they were last. */
  let drawn = new Map<Piece, { how: string; now: Piece }>()

  /** A piece drawn anew, `how`, which it says of itself (`as`) where that says no less. */
  const anew = (piece: Piece, how: string, items: () => DisplayItem[], as = (_: readonly DisplayItem[]) => how): Piece => {
    const was = drawn.get(piece)
    if (was?.how === how) return was.now
    const set = items()
    const now = pieceAt({ ...piece, ...made.sized(set, roomOf(piece.rect ?? piece.box)) }, level)
    const it = { ...now, as: now.as === undefined ? as(set) : `${as(set)} ${now.as}` }
    drawn.set(piece, { how, now: it })
    return it
  }
  const card = (piece: Piece, its: SceneCard): Piece => {
    if (!far || !growsFar(its)) return pieceAt(piece, level)
    const live = { ...drawing.live!, far }
    return anew(piece, `${far.step} ${far.name.tight}`, () => cardItems(its, { ...drawing, live }), (items) => cardAs(live.far, items))
  }
  const line = (piece: Piece, its: SceneConnector): Piece => {
    const label = its.label ? places.labelOf(piece.id) : undefined
    if (!label) return pieceAt(piece, level)
    if (typeof label === 'object') return anew(piece, `${label.at.x} ${label.at.y} ${label.scale} ${label.text}`, () => connector({ ...its, label: label.text, labelAt: label.at }, measure, label.scale))
    const bare = anew(piece, 'waits', () => connector({ ...its, label: undefined }, measure))
    return label === 'soon' ? { ...bare, soon: true } : bare
  }
  const at = (piece: Piece): Piece => {
    if (!far) return piece
    const its = cardOf.get(piece.id)
    if (its) return card(piece, its)
    const connects = lineOf.get(piece.id)
    if (connects) return line(piece, connects)
    const [group, { groups, frame }] = [groupOf.get(piece.id), places.frames]
    const name = group === undefined ? undefined : groups.get(group)
    if (name) return anew(piece, `${name.font} ${name.top}`, () => [groupFrame(scene.groups![group!]!, drawing, { scale: name.font / 12, top: name.top })])
    if (piece.of === 'frame' && frame?.scale !== 1) return anew(piece, frame ? `${frame.scale} ${frame.kind}` : 'waits', () => boundary(scene.boundary!, measure, FRAME_LINE, frame ?? 'waits'))
    return pieceAt(piece, level)
  }
  /** Whether a piece may reach into a part of the view, as it is drawn now. */
  const near = (piece: Piece, area: Box) => {
    if (reaches(piece, area)) return true
    const label = far && lineOf.get(piece.id)?.label ? places.labelOf(piece.id) : undefined
    return typeof label === 'object' && reaches({ box: places.boxOf(label) }, area)
  }
  return {
    title: scene.title,
    credits: creditsOf(scene, drawing),
    arrowheads: arrowheadsIn(pieces),
    pieces,
    goTo(zoom, sight, lit = UNLIT) {
      if (farAt(zoom)?.step !== far?.step) drawn = new Map()
      ;[level, far] = [levelAt(zoom), farAt(zoom)]
      places.goTo(zoom, sight, lit)
    },
    place(count) {
      const ids = places.place(count)
      return { pieces: ids.map((id) => at(inPicture.get(id)!)), more: !places.done }
    },
    at,
    within(area) {
      if (!far) return pieces.filter((piece) => reaches(piece, area))
      const wider = { x: area.x - FURTHER, y: area.y - FURTHER, width: area.width + 2 * FURTHER, height: area.height + 2 * FURTHER }
      return pieces.flatMap((piece) => {
        const now = near(piece, wider) ? at(piece) : undefined
        return now && reaches(now, area) ? [now] : []
      })
    },
    light(lit, zoom) {
      const before = places.touched
      places.light(lit, zoom)
      return [...new Set([...before, ...places.touched])].map((id) => at(inPicture.get(id)!))
    },
  }
}

/** The labels of a view's lines as they are placed far out: not one of a line with a slanting piece, which has no side to stand at and waits. */
function labelsOf(lines: ReadonlyMap<string, SceneConnector>, onFrame: readonly string[], { courses, frameLines, frame }: ViewParts): FarLabelInput[] {
  const upright = (points: readonly Point[]) => points.length > 1 && points.every((to, i) => i === 0 || to.x === points[i - 1]!.x || to.y === points[i - 1]!.y)
  return [...lines].flatMap(([id, { label, labelAt }], i) => {
    const its = i - (lines.size - onFrame.length)
    const route = its < 0 ? courses[i]!.points : frameLines[its]!.points
    // A line to the frame says what the opened box does outside: its label stands there.
    return label && labelAt && upright(route) ? [{ id, text: label, route, at: labelAt, ...(its >= 0 && frame && { keepOff: [frame] }) }] : []
  })
}

/** Whether a card is drawn another way far out: not a note, whose words are all it has, nor a sign without a word. */
const growsFar = (card: SceneCard): boolean => !(card.shape === 'stickyNote' || (card.uml && !card.shape && isControlNode(card.uml.metaclass)) || vertexSize(card.uml))

/** What a sequence and a timing diagram have under their messages, piece by piece in the order of its items. */
function addDiagram(made: Pieces, { sequence, interaction, timing, events }: ViewParts, sequenceDrawn: ReturnType<typeof interactionItems> | undefined, timingDrawn: DisplayItem[] | undefined, nameOf: (id: string) => string): void {
  interaction?.fragments.forEach((fragment, i) =>
    made.add({
      id: `fragment:${fragment.id}`,
      of: 'fragment',
      thing: fragment.id,
      name: `Fragment ${fragment.operator}${fragment.text ? ` ${fragment.text}` : ''}`,
      room: roomOf(fragment.box),
      rect: boxOf(fragment.box),
      items: [sequenceDrawn!.under[i]!],
    }),
  )
  const drawn = timingDrawn ?? []
  timing?.bands.forEach((band, i) =>
    made.add({ id: `timeline:${band.id}`, of: 'timeline', thing: band.id, name: nameOf(band.id), room: roomOf(band.box), rect: boxOf(band.box), data: { style: band.style, name: nameOf(band.id) }, items: [drawn[i]!] }),
  )
  timing?.constraints.forEach((constraint, i) => {
    const { id, x1, x2, y } = constraint
    made.add({ id: `constraint:${id}`, of: 'constraint', thing: id, name: `Constraint ${constraint.text} of ${nameOf(constraint.lifeline)}`, room: new Extent().add(x1, y, x2 - x1, 0, 6), items: [drawn[timing.bands.length + i]!] })
  })
  if (timing) made.add({ id: 'axis', of: 'axis', room: new Extent().add(timing.axis.x1, timing.axis.y, timing.axis.x2 - timing.axis.x1, 0, 6), items: [drawn.at(-1)!] })
  const lifelines = interaction?.lifelines ?? sequence?.lifelines ?? []
  for (const line of lifelines) made.add({ id: `lifeline:${line.id}`, of: 'lifeline', thing: line.id, room: new Extent().add(line.x, line.top, 0, line.bottom - line.top, EDGE), items: [lifelineItem(line)] })
  if (!interaction) return
  const over = [...sequenceDrawn!.over]
  const counts = new Map<string, number>()
  for (const { lifeline, box } of interaction.activations) {
    const count = (counts.get(lifeline) ?? 0) + 1
    counts.set(lifeline, count)
    made.add({ id: `activation:${lifeline}:${count}`, of: 'activation', thing: lifeline, room: roomOf(box), rect: boxOf(box), items: [over.shift()!] })
  }
  for (const { id, x, bottom, destroyed } of interaction.lifelines) if (destroyed) made.add({ id: `destroyed:${id}`, of: 'destroyed', thing: id, room: new Extent().add(x, bottom, 0, 0, 9), items: [over.shift()!] })
  for (const event of events) {
    const at = event.message === undefined ? `${event.lifeline}:${event.name}` : `${event.message}:${event.end}`
    made.add({ id: `event:${at}`, of: 'event', thing: event.lifeline, name: `Event occurrence ${event.name} of ${nameOf(event.lifeline)}`, room: new Extent(), items: [over.shift()!] })
  }
}

/** A piece before its room is known in full. */
type Made = Parameters<Pieces['add']>[0]

/** A card's piece. */
const cardPiece = (card: SceneCard, id: string, input: SceneInput, drawing: Drawing): Made => ({
  id: `card:${id}`,
  of: isPort(card) ? 'port' : card.shape === 'stickyNote' ? 'note' : 'card',
  thing: id,
  name: card.name,
  room: roomOf(card, card.shape === 'stickyNote' ? EDGE + NOTE_SHADE : EDGE),
  rect: boxOf(card),
  ...(!input.locked && { handles: ['right'] }),
  ...(card.faded && { faded: true as const }),
  data: cardData(card),
  items: cardItems(card, drawing),
})

/** The lines of a view, its messages and the lines to its frame, in the order the scene has their connectors. */
function connectorsOf({ view, courses, sequence, interaction, timing, frameLines }: ViewParts, connectors: readonly SceneConnector[], nameOf: (id: string) => string, { measure }: Drawing): { lines: Made[]; messages: Made[]; frameLines: Made[] } {
  let next = 0
  const drawn = () => connector(connectors[next++]!, measure)
  const lines = courses.map(
    ({ line, points }): Made => ({
      id: `line:${line.id}`,
      of: 'line',
      thing: line.id,
      name: `${nameOf(line.from)} to ${nameOf(line.to)}${line.label ? `: ${line.label}` : ''}`,
      room: roomAlong(points, ENDS),
      data: {
        ...(line.colour && { colour: line.colour }),
        ...(line.line && { line: line.line }),
        ...(line.lifted && { lifted: 'true' }),
        ...(line.uml && { uml: line.uml.metaclass }),
        ...(line.sysml && { sysml: line.sysml.metaclass }),
      },
      items: drawn(),
    }),
  )
  const messages: Made[] = []
  const message = (id: string, { from, to, said, points, data, open }: { from: string; to: string; said: string; points: readonly Point[]; data: Record<string, string>; open: boolean }) =>
    messages.push({ id: `message:${id}`, of: 'message', thing: id, name: `${nameOf(from)} to ${nameOf(to)}: ${said}`, room: roomAlong(points, ENDS), data, items: withHead(drawn(), open) })
  // A step of a flow drawn as a sequence is numbered there (`sequenceOfView`): its own id stays the same.
  for (const m of sequence?.messages ?? [])
    message(view.flow!.steps[Number(m.id) - 1]!.id, {
      from: m.from,
      to: m.to,
      said: m.label,
      points: [
        { x: m.x1, y: m.y },
        { x: m.x2, y: m.y },
      ],
      data: { ...(m.reply && { reply: 'true' }), direction: m.direction },
      open: false,
    })
  for (const m of interaction?.messages ?? []) message(m.id, { from: m.from, to: m.to, said: m.text, points: messagePoints(m), data: { kind: m.kind, direction: m.direction }, open: m.kind !== 'sync' && m.kind !== 'destroy' })
  for (const m of timing?.messages ?? []) message(m.id, { from: m.from, to: m.to, said: m.text, points: m.points, data: { kind: m.kind }, open: true })
  return { lines, messages, frameLines: frameLines.map((line): Made => ({ id: `frameLine:${line.key}`, of: 'frameLine', thing: line.other, name: line.says, room: roomAlong(line.points, ENDS), items: drawn() })) }
}
