import { CARD_GAP, ENCLOSING_FRAME, FRAME, GROUP_FRAME, cardSize, cardsWithin, isPort, isStickyNote, nestedCards, nestedTitleWidth, outsideNameBox, ownOf, portNameOutside, sysmlTitle } from '@drillgram/model'
import type { Size, ViewGroup, WorkspaceEvent } from '@drillgram/model'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import { besideTheirCards } from '../components/canvas/besideFrame'
import type { Side } from '../components/canvas/besideFrame'
import { placeBlock } from '../components/canvas/blockPlace'
import type { Box } from '../components/canvas/geometry'
import { packLanes } from '../components/canvas/lanes'
import { clearOfCards } from '../components/canvas/notes'
import { routeWithClearLabels } from '../components/canvas/routeLabels'
import { arrangeNested } from '../lib/arrangeNested'
import type { Reach } from '../lib/arrangeNested'
import { FRAME_CARD } from '../scene/frameLines'
import type { FrameLine } from '../scene/frameLines'
import { frameAround, framedOf, linesInside } from '../scene/frames'
import type { Boundary, Enclosure, LabelSize } from '../scene/frames'
import type { ViewLine } from '../scene/lines'
import { SNAP_GRID, attachedOf } from './places'
import type { Opened } from './places'

// "Arrange" (#114): the cards of the open view laid out by the layout engine, the frame of the
// opened box, the box around it (J96), groups and lanes kept whole, a SysML part inside its owner
// (#103), notes and ports along with their cards. A plain function of the view and of the platform's
// engine; the editor adds the wait and the glide, an agent's session needs no page.

/** The card the boundary around stands as among the cards outside it, for the layout engine. */
export const ENCLOSURE_CARD = '\u0000enclosure'
/** Room around the frame's cards that its own connectors may take, in px. */
const FRAME_SLACK = 20
/** How far a card stands off the frame it was arranged around, beyond that room: space for a connector's label. */
const NEIGHBOUR_GAP = 60
/** Room beside a label at either end, between a card and the frame: a label clear of both. */
const LABEL_ROOM = 12
/** The room a frame's block takes around its cards when it is arranged: the frame's own, up to the grid, so its cards stay on it. */
const GROUP_BLOCK = {
  side: Math.ceil(GROUP_FRAME.side / SNAP_GRID) * SNAP_GRID,
  top: Math.ceil(GROUP_FRAME.top / SNAP_GRID) * SNAP_GRID,
  bottom: Math.ceil(GROUP_FRAME.bottom / SNAP_GRID) * SNAP_GRID,
}

type Card = Box & { id: string }

/** What arranging the open view works from: the view, what it draws (the scene's parts) and the platform's engine. */
export interface ArrangeContext {
  opened: Opened
  /** The lines the view shows (`linesOfView`). */
  lines: readonly ViewLine[]
  /** The lines to the frame of the opened box (`frameLinesOf`). */
  frameLines: readonly FrameLine[]
  /** The frame of the opened box (`boundaryOf`). */
  boundary: Boundary | undefined
  /** The box around it (`enclosureOf`, J96). */
  enclosure: Enclosure | undefined
  labelSize: LabelSize
  /** The engine, for the lines inside the frame. */
  engine: LayoutEngine | undefined
  /** The engine's arrange: in a worker on the page. */
  arrange: (request: ArrangeRequest, signal?: AbortSignal) => Promise<ArrangeResponse>
  /** Given up: the engine's work ends, and `arrangedView` throws the signal's reason. */
  signal?: AbortSignal
}

/**
 * The engine asked with every card as large as the next half pixel, and what it answers with each as
 * large as it was, where the engine made it no larger. It moves cards by whole pixels: two whose
 * sizes have other fractions than a half (a drawing's cards keep theirs, J180) can end nearer than
 * the gap it keeps, by less than a pixel, and it then finds no layout. A size that is on a half
 * already is asked as it is.
 */
function onHalfPixels(arrange: ArrangeContext['arrange']): ArrangeContext['arrange'] {
  const up = (length: number) => Math.ceil(length * 2) / 2
  return async (request, signal) => {
    const answer = await arrange({ ...request, cards: request.cards.map((card) => ({ ...card, width: up(card.width), height: up(card.height) })) }, signal)
    const were = new Map(request.cards.map((card) => [card.id, card]))
    const cards = answer.cards.map((card) => {
      const was = were.get(card.id) ?? card
      return { ...card, width: card.width === up(was.width) ? was.width : card.width, height: card.height === up(was.height) ? was.height : card.height }
    })
    return { ...answer, cards }
  }
}

/**
 * The connections around the frame, with the frame as one card: its own, and those of cards
 * inside with cards outside, which run to the frame at this level. For "Arrange" and for a card
 * dropped outside the frame.
 */
export function aroundTheFrame({ opened, lines, frameLines, labelSize }: Pick<ArrangeContext, 'opened' | 'lines' | 'frameLines' | 'labelSize'>) {
  const framed = framedOf(opened.workspace, opened.view.id)
  if (!framed) return []
  const { isInside } = framed
  const end = (id: string) => (isInside(id) ? FRAME_CARD : id)
  const around = lines
    .filter((link) => !(isInside(link.from) && isInside(link.to)))
    .map((link) => ({ from: end(link.from), to: end(link.to), label: link.label ? labelSize(link.label) : undefined }))
  for (const link of frameLines) {
    around.push({
      from: link.inwards ? link.other : FRAME_CARD,
      to: link.inwards ? FRAME_CARD : link.other,
      label: link.label ? labelSize(link.label) : undefined,
    })
  }
  return around.filter((link) => link.from !== link.to)
}

/** The lines and labels between the frame's cards, routed for the places the cards are arranged to. */
function linesInsideAt(ctx: ArrangeContext, cards: readonly Card[]): Box[] {
  const { engine, lines, labelSize } = ctx
  if (!engine || cards.length < 2) return []
  const ids = new Set(cards.map((card) => card.id))
  const among = lines.filter((link) => ids.has(link.from) && ids.has(link.to))
  if (among.length === 0) return []
  try {
    const answer = routeWithClearLabels(engine, {
      cards: [...cards],
      connections: among.map((link) => ({ from: link.from, to: link.to, label: link.label ? labelSize(link.label) : undefined })),
    })
    const routed = new Map(among.map((link, i) => [link.id, { route: answer.routes[i] ?? [], labelAt: answer.labels[i] ?? undefined }]))
    return linesInside(lines, (id) => ids.has(id), (link) => routed.get(link.id), labelSize)
  } catch (error) {
    console.warn('The layout engine could not route the connectors inside the frame:', error)
    return []
  }
}

/**
 * The cards outside the frame laid out around it, the frame being one card of its own around the
 * cards inside, which are already arranged and move along with it. Every card, inside and
 * outside; `undefined` when the engine finds no layout (the cards outside then stay).
 */
async function arrangeAroundFrame(ctx: ArrangeContext, inside: readonly Card[], outside: Card[], shortPaths: boolean) {
  const { boundary } = ctx
  // The frame is drawn around the lines and labels between its cards too, and a long label
  // reaches past them: the block is as large as the frame will be drawn.
  const drawn = [...inside, ...linesInsideAt(ctx, inside)]
  const box =
    inside.length > 0
      ? {
          x: Math.min(...drawn.map((card) => card.x)) - FRAME.side - FRAME_SLACK,
          y: Math.min(...drawn.map((card) => card.y)) - FRAME.top - FRAME_SLACK,
          right: Math.max(...drawn.map((card) => card.x + card.width)) + FRAME.side + FRAME_SLACK,
          bottom: Math.max(...drawn.map((card) => card.y + card.height)) + FRAME.bottom + FRAME_SLACK,
        }
      : boundary && {
          x: boundary.x - FRAME_SLACK,
          y: boundary.y - FRAME_SLACK,
          right: boundary.x + boundary.width + FRAME_SLACK,
          bottom: boundary.y + boundary.height + FRAME_SLACK,
        }
  if (!box) return undefined
  const frame = { id: FRAME_CARD, x: box.x, y: box.y, width: box.right - box.x, height: box.bottom - box.y }
  try {
    const laid = new Set([...outside.map((card) => card.id), FRAME_CARD])
    const answer = await ctx.arrange({ cards: [...outside, frame], connections: aroundTheFrame(ctx).filter((link) => laid.has(link.from) && laid.has(link.to)), shortPaths }, ctx.signal)
    const placed = answer.cards.find((card) => card.id === FRAME_CARD)
    if (!placed) return undefined
    const by = { x: placed.x - frame.x, y: placed.y - frame.y }
    const around = answer.cards.filter((card) => card.id !== FRAME_CARD)
    // A frame that holds nothing has no cards to take along: it is drawn where its first card
    // will stand, wherever the engine put it. So its neighbours come to it instead, in whole
    // steps of the grid.
    if (inside.length === 0) {
      const back = { x: Math.round(by.x / SNAP_GRID) * SNAP_GRID, y: Math.round(by.y / SNAP_GRID) * SNAP_GRID }
      return around.map((card) => ({ ...card, x: card.x - back.x, y: card.y - back.y }))
    }
    const moved = inside.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
    // The engine laid the frame out as one card: it cannot know where in the frame the card of
    // a neighbour stands. So each neighbour goes to the side nearest to the cards it connects
    // to, level with them, and its connectors are short.
    // A card beside the frame keeps the room the longest label of its lines into the frame takes
    // between them, beyond what the frame keeps around its cards (J42).
    const toFrame = aroundTheFrame(ctx)
    const offFrame = (card: { id: string }, side: Side) => {
      const along = side === 'left' || side === 'right' ? 'width' : 'height'
      const room = toFrame
        .filter((link) => (link.from === card.id && link.to === FRAME_CARD) || (link.to === card.id && link.from === FRAME_CARD))
        .map((link) => (link.label ? link.label[along] + 2 * LABEL_ROOM - FRAME_SLACK : 0))
      return Math.max(NEIGHBOUR_GAP, ...room)
    }
    const beside = besideTheirCards({ ...frame, x: placed.x, y: placed.y }, moved, around, ctx.lines, NEIGHBOUR_GAP, SNAP_GRID, offFrame)
    return [...moved, ...(beside ?? around)]
  } catch (error) {
    ctx.signal?.throwIfAborted()
    console.warn('The layout engine could not lay out the cards around the frame:', error)
    return undefined
  }
}

/**
 * The cards outside the frame laid out around it, with the boundary of the box around (J96) kept
 * whole: first the frame among the cards that boundary holds, then that boundary, one card of its
 * own, among the rest. Without such a boundary as `arrangeAroundFrame`.
 */
async function arrangeAroundEnclosure(ctx: ArrangeContext, inside: readonly Card[], outside: Card[], shortPaths: boolean) {
  const around = ctx.enclosure
  if (!around) return arrangeAroundFrame(ctx, inside, outside, shortPaths)
  const siblings = outside.filter((card) => around.members.has(card.id))
  const others = outside.filter((card) => !around.members.has(card.id))
  const first = siblings.length > 0 ? await arrangeAroundFrame(ctx, inside, siblings, shortPaths) : [...inside]
  if (!first || others.length === 0) return first
  // The block: the frame as it will be drawn, its lines and labels too, and the cards held, with
  // the boundary's room around them, up to the grid.
  const ids = new Set(inside.map((card) => card.id))
  const own = first.filter((card) => ids.has(card.id))
  const frame = own.length > 0 ? frameAround(own, linesInsideAt(ctx, own)) : ctx.boundary
  if (!frame) return undefined
  const boxes = [frame, ...first.filter((card) => !ids.has(card.id))]
  const up = (value: number) => Math.ceil(value / SNAP_GRID) * SNAP_GRID
  const x = Math.min(...boxes.map((b) => b.x)) - up(ENCLOSING_FRAME.side) - FRAME_SLACK
  const y = Math.min(...boxes.map((b) => b.y)) - up(ENCLOSING_FRAME.top) - FRAME_SLACK
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + up(ENCLOSING_FRAME.side) + FRAME_SLACK
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + up(ENCLOSING_FRAME.bottom) + FRAME_SLACK
  const block = { id: ENCLOSURE_CARD, x, y, width: right - x, height: bottom - y }
  const held = (id: string) => id === FRAME_CARD || around.members.has(id)
  const laid = new Set([...others.map((card) => card.id), ENCLOSURE_CARD])
  const connections = aroundTheFrame(ctx)
    .map((link) => ({ ...link, from: held(link.from) ? ENCLOSURE_CARD : link.from, to: held(link.to) ? ENCLOSURE_CARD : link.to }))
    .filter((link) => link.from !== link.to && laid.has(link.from) && laid.has(link.to))
  try {
    const answer = await ctx.arrange({ cards: [...others, block], connections, shortPaths }, ctx.signal)
    const placed = answer.cards.find((card) => card.id === ENCLOSURE_CARD)
    if (!placed) return undefined
    // The block's cards on the grid with it.
    const by = { x: Math.round((placed.x - block.x) / SNAP_GRID) * SNAP_GRID, y: Math.round((placed.y - block.y) / SNAP_GRID) * SNAP_GRID }
    return [...first.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y })), ...answer.cards.filter((card) => card.id !== ENCLOSURE_CARD)]
  } catch (error) {
    ctx.signal?.throwIfAborted()
    console.warn('The layout engine could not lay out the cards around the boundary:', error)
    return undefined
  }
}

/**
 * Arrange cards, the frames around some of them (groups) kept whole: the cards of each frame are
 * laid out among themselves first, then every frame is one card among the others, as large as
 * its cards with the frame around them, and its cards move with it. A frame inside a frame (J79)
 * is such a card inside the one around it, laid out first. A frame of which only some cards are
 * arranged is no block: those cards are arranged as any other.
 */
async function arrangeWithGroups(ctx: ArrangeContext, cards: Card[], connections: { from: string; to: string; label?: Size }[], shortPaths: boolean): Promise<Card[]> {
  const asked = new Set(cards.map((card) => card.id))
  const groups = ctx.opened.view.groups ?? []
  const whole = groups.filter((group) => {
    const all = cardsWithin(groups, group.id)
    return all.length > 0 && all.every((id) => asked.has(id))
  })
  if (whole.length === 0) return (await ctx.arrange({ cards, connections, shortPaths }, ctx.signal)).cards
  const isWhole = new Set(whole.map((group) => group.id))
  const blockId = (group: ViewGroup) => `\u0000group ${group.id}`
  // The block the lanes of an activity stand in, side by side (J106).
  const LANES_ID = '\u0000lanes'

  /**
   * Cards and frames laid out side by side, each frame a block that brings its cards along: the
   * cards where they land, and what was laid out (the cards and the frames' blocks).
   */
  async function lay(own: Card[], frames: ViewGroup[]): Promise<{ cards: Card[]; items: Box[] }> {
    const framed = await Promise.all(frames.map(block))
    // The partitions of a UML activity (J106): each lane was laid out on its own, as any frame;
    // the lanes then stand side by side in their order, as one block (lanes.ts).
    const isLane = frames.map((frame) => frame.style === 'umlPartition')
    const lanes = framed.filter((_, at) => isLane[at])
    const packing = lanes.length > 1
    const blocks = packing ? [...framed.filter((_, at) => !isLane[at]), laneBlock(lanes)] : framed
    const holder = new Map<string, string>()
    frames.forEach((frame, at) => cardsWithin(groups, frame.id).forEach((id) => holder.set(id, packing && isLane[at] ? LANES_ID : blockId(frame))))
    const here = new Set([...own.map((card) => card.id), ...holder.keys()])
    const end = (id: string) => holder.get(id) ?? id
    const between = connections
      .filter((link) => here.has(link.from) && here.has(link.to))
      .map((link) => ({ ...link, from: end(link.from), to: end(link.to) }))
      .filter((link) => link.from !== link.to)
    const items = [...own, ...blocks.map((b) => b.box)]
    const placed = items.length > 1 ? (await ctx.arrange({ cards: items, connections: between, shortPaths }, ctx.signal)).cards : items
    const inside = new Map(blocks.map((b) => [b.box.id, b.inside]))
    return {
      cards: placed.flatMap((item) => inside.get(item.id)?.map((card) => ({ ...card, x: item.x + card.x, y: item.y + card.y })) ?? [item]),
      items: placed,
    }
  }

  /** A frame as one block: its cards and the frames in it laid out, the frame's room around them. */
  async function block(group: ViewGroup): Promise<{ box: Card; inside: Card[] }> {
    const { cards: laid, items } = await lay(
      cards.filter((card) => group.members.includes(card.id)),
      whole.filter((g) => g.parent === group.id),
    )
    const x = Math.min(...items.map((item) => item.x)) - GROUP_BLOCK.side
    const y = Math.min(...items.map((item) => item.y)) - GROUP_BLOCK.top
    const right = Math.max(...items.map((item) => item.x + item.width)) + GROUP_BLOCK.side
    const bottom = Math.max(...items.map((item) => item.y + item.height)) + GROUP_BLOCK.bottom
    return {
      box: { id: blockId(group), x, y, width: right - x, height: bottom - y },
      // Where each card stands in its block.
      inside: laid.map((card) => ({ ...card, x: card.x - x, y: card.y - y })),
    }
  }

  /** Lanes laid out each on its own, next to each other: one block, its cards where their lanes put them. */
  function laneBlock(lanes: { box: Card; inside: Card[] }[]): { box: Card; inside: Card[] } {
    const packed = packLanes(
      lanes.map((lane) => lane.box),
      0,
    )
    return {
      box: { id: LANES_ID, x: 0, y: 0, width: Math.max(...packed.map((lane) => lane.x + lane.width)), height: Math.max(...packed.map((lane) => lane.height)) },
      inside: lanes.flatMap((lane, at) => lane.inside.map((card) => ({ ...card, x: card.x + packed[at]!.x, y: card.y + packed[at]!.y }))),
    }
  }

  // A card of a frame that is not whole is arranged as any other.
  const loose = cards.filter((card) => !whole.some((group) => group.members.includes(card.id)))
  const outermost = whole.filter((group) => group.parent === undefined || !isWhole.has(group.parent))
  return (await lay(loose, outermost)).cards
}

/**
 * How far the ports on a card's border reach out of it on each side (J109), and their names where
 * those stand outside it: a container is sized around them too, as the model does (`keptNestedParts`).
 */
function reachOfPorts({ workspace, view }: Opened, id: string): Reach {
  const at = ownOf(view.positions, id)
  const reach = { left: 0, top: 0, right: 0, bottom: 0 }
  if (at === undefined) return reach
  const size = cardSize(view, id)
  for (const [port, on] of Object.entries(view.attached ?? {})) {
    const p = on === id ? ownOf(view.positions, port) : undefined
    const object = p && workspace.model.objects.find((one) => one.id === port)
    // A note stuck on the card may lie over anything, the container's border too.
    if (p === undefined || object === undefined || !isPort(object)) continue
    const own = { ...p, ...cardSize(view, port) }
    const named = portNameOutside(object) ? [outsideNameBox({ ...at, ...size }, own, sysmlTitle(object.name, object.sysml))] : []
    for (const box of [own, ...named]) {
      reach.left = Math.max(reach.left, at.x - box.x)
      reach.top = Math.max(reach.top, at.y - box.y)
      reach.right = Math.max(reach.right, box.x + box.width - at.x - size.width)
      reach.bottom = Math.max(reach.bottom, box.y + box.height - at.y - size.height)
    }
  }
  return reach
}

/** What "Arrange" made of the view: the change and how many cards it lays out; or no free place for them. */
export type Arranged = { event: WorkspaceEvent; chosen: number } | { noPlace: true }

/**
 * The open view arranged: every card, or `selection` (`boxIds` of an agent, the cards selected
 * with "Arrange selection"); `shortPaths` asks for short lines before TALA's levels and rows (J131).
 * Throws what the engine throws.
 */
export async function arrangedView(asked: ArrangeContext, { selection, shortPaths }: { selection?: readonly string[]; shortPaths: boolean }): Promise<Arranged> {
  const ctx = { ...asked, arrange: onHalfPixels(asked.arrange) }
  const { opened } = ctx
  const { workspace, view } = opened
  const framed = framedOf(workspace, view.id)
  const attached = attachedOf(opened)
  const isNoteCard = (id: string) => isStickyNote(workspace.model.objects.find((object) => object.id === id))
  const every = Object.entries(view.positions).map(([id, p]) => ({ id, ...p, ...cardSize(view, id) }))
  // Sticky notes (J69) are no part of the layout: the cards are laid out as if they were not
  // there, and the notes are then only made clear of them (`clearOfCards`). A port stuck on its
  // box (J109) goes along with it as a stuck note does.
  const rides = (id: string) => isNoteCard(id) || attached(id)
  const all = every.filter((card) => !rides(card.id))
  const notes = every.filter((card) => rides(card.id))
  // On a diagram with a frame, the cards inside it: its neighbours stay around it.
  const own = framed ? all.filter((card) => framed.isInside(card.id)) : all
  const chosen = new Set((selection ?? own.map((card) => card.id)).filter((id) => !rides(id)))
  // A connection of a port is laid out as one of its box.
  const end = (id: string) => (isNoteCard(id) ? id : (ownOf(view.attached, id) ?? id))
  const staying = all.filter((card) => !chosen.has(card.id))
  // People are laid out as every other box is, next to what they use (J126).
  const laying = all.filter((card) => chosen.has(card.id))
  const among = (link: { from: string; to: string }) => chosen.has(end(link.from)) && chosen.has(end(link.to)) && end(link.from) !== end(link.to)
  // A part inside its owner's card (SysML's interconnection view) is laid out inside it (#103).
  const laid = await arrangeNested(
    laying,
    ctx.lines.filter(among).map((link) => ({ from: end(link.from), to: end(link.to), label: link.label ? ctx.labelSize(link.label) : undefined })),
    nestedCards(workspace, view),
    (cards, connections) => arrangeWithGroups(ctx, cards, connections, shortPaths),
    (id) => reachOfPorts(opened, id),
    (id) => nestedTitleWidth(workspace.model.objects.find((object) => object.id === id)),
  )
  // With a frame, the whole diagram: then the frame, a card of its own, among its neighbours.
  const whole = framed && !selection && staying.length > 0
  const around = whole ? await arrangeAroundEnclosure(ctx, laid, staying, shortPaths) : undefined
  const cards = around ?? laid
  const by = placeBlock(cards, around ? [] : staying, CARD_GAP, SNAP_GRID)
  if (!by) return { noPlace: true }
  const moved = cards.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y }))
  // A note stuck on a card goes the same way, on anything; a loose note is made clear of the
  // cards and the loose notes, nothing else.
  const now = new Map(moved.map((card) => [card.id, card]))
  const along = notes.flatMap((note) => {
    const on = ownOf(view.attached, note.id)
    const [to, was] = [on === undefined ? undefined : now.get(on), on === undefined ? undefined : ownOf(view.positions, on)]
    return to && was ? [{ ...note, x: note.x + to.x - was.x, y: note.y + to.y - was.y }] : []
  })
  const loose = notes.filter((note) => !attached(note.id))
  const notesNow = [...along, ...clearOfCards([...moved, ...staying], loose, CARD_GAP, SNAP_GRID)].filter((note) => {
    const was = view.positions[note.id]!
    return note.x !== was.x || note.y !== was.y
  })
  return {
    event: {
      type: 'viewArranged',
      view: view.id,
      cards: [...moved, ...notesNow].map((card) => ({ object: card.id, to: { x: card.x, y: card.y }, size: { width: card.width, height: card.height } })),
    },
    chosen: chosen.size,
  }
}
