import { framePorts, ownOf, reachesCard } from '@drillgram/model'
import type { Point, Size, Workspace } from '@drillgram/model'
import { elbow } from '../components/canvas/geometry'
import type { Box } from '../components/canvas/geometry'
import { joins, routePath } from '../components/canvas/routePath'
import { framedOf } from './frames'
import type { CardBoxes, LabelSize, Routes } from './frames'
import type { ViewLine } from './lines'

// The connections of the opened box itself, made a level up ("Customer buys from Online Shop")
// (#112): the other end stands on the view as a card outside the frame (the model puts it there),
// and the line runs between that card and the frame. Once a line between that card and a card
// inside says it more exactly, the one to the frame is left out. Around the frame, the frame is a
// card of its own: the layout engine routes these lines between it and the cards outside.

/** The frame's id when it stands as a card among its neighbours: no object has it. */
export const FRAME_CARD = '\u0000frame'

/** A line to the frame: the card outside it stands for, which way it runs, and what it says. */
export interface FrameLine {
  key: string
  other: string
  inwards: boolean
  label: string
  /** In words, for what reads the page: "Customer to Online Shop: Buys from". */
  says: string
}

/** Whether two boxes touch or overlap. */
export const overlaps = (a: Box, b: Box) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/**
 * The lines to the frame of the view `viewId` of `ws`: one per card outside (of `cards`, those
 * shown) and way round, however many connections it stands for. None on a flow (J13), which
 * draws its steps only, nor on a view about no box.
 */
export function frameLinesOf(ws: Workspace, viewId: string, cards: readonly { id: string; data: { name: string } }[], lines: readonly ViewLine[]): FrameLine[] {
  const framed = framedOf(ws, viewId)
  const view = ws.views.find((v) => v.id === viewId)
  if (!framed || !view || view.flow !== undefined) return []
  const { about, isInside, parentOf } = framed
  const outside = new Map(cards.filter((card) => !isInside(card.id)).map((card) => [card.id, card.data.name]))
  const explicit = new Set<string>()
  for (const line of lines) {
    if (isInside(line.from) && !isInside(line.to)) explicit.add(line.to)
    if (isInside(line.to) && !isInside(line.from)) explicit.add(line.from)
  }
  const found = new Map<string, { other: string; inwards: boolean; labels: string[] }>()
  for (const connection of ws.model.connections) {
    const inwards = connection.to === about.id
    const end = inwards ? connection.from : connection.from === about.id ? connection.to : undefined
    // The other end as the view shows it: itself, or what it is a part of (a container of
    // another system stands here as that system).
    let other = end
    while (other !== undefined && !outside.has(other)) other = parentOf(other)
    if (other === undefined || explicit.has(other)) continue
    // An infrastructure node is drawn only where it stands itself, and no box stands for it (J82).
    if (!reachesCard(ws, end!, other)) continue
    const key = `${other} ${inwards}`
    const text = [connection.label, connection.technology && `[${connection.technology}]`].filter(Boolean).join(' ')
    const entry = found.get(key) ?? { other, inwards, labels: [] }
    entry.labels.push(text)
    found.set(key, entry)
  }
  return [...found.entries()].map(([key, { other, inwards, labels }]) => {
    const label = labels.length === 1 ? labels[0]! : `${labels.length} connections`
    const [from, to] = inwards ? [outside.get(other)!, about.name] : [about.name, outside.get(other)!]
    return { key, other, inwards, label, says: `${from} to ${to}${label ? `: ${label}` : ''}` }
  })
}

/** The cards outside the frame, where they stand now: no sticky note stuck on a card, no port on the frame. */
export function outsideOf(ws: Workspace, viewId: string, boxes: CardBoxes): (Box & { id: string })[] {
  const framed = framedOf(ws, viewId)
  const view = ws.views.find((v) => v.id === viewId)
  if (!framed || !view) return []
  const onFrame = new Set(framePorts(ws, viewId))
  return [...boxes].filter(([id]) => !framed.isInside(id) && ownOf(view.attached, id) === undefined && !onFrame.has(id)).map(([id, box]) => ({ id, ...box }))
}

/** What the engine is asked to lay the lines to the frame for, the frame a card; none where no line has a way. */
export function frameRouteRequestOf(frame: Box, outside: readonly (Box & { id: string })[], lines: readonly FrameLine[], labelSize: LabelSize) {
  if (lines.length === 0) return undefined
  // A card dragged onto the frame has no way to it, and the engine takes no cards that touch.
  const cards = outside.filter((card) => !overlaps(card, frame))
  const standing = new Set(cards.map((card) => card.id))
  const routed = lines.filter((line) => standing.has(line.other))
  if (routed.length === 0) return undefined
  const request = {
    cards: [...cards, { id: FRAME_CARD, x: frame.x, y: frame.y, width: frame.width, height: frame.height }],
    connections: routed.map((line) => ({
      from: line.inwards ? line.other : FRAME_CARD,
      to: line.inwards ? FRAME_CARD : line.other,
      label: line.label ? labelSize(line.label) : undefined,
    })),
  }
  return { request, routed }
}

/** A line to the frame as drawn: its path and the middle of its label, the points it runs through. */
export interface BoundaryLine {
  key: string
  path: string
  labelX: number
  labelY: number
  label: string
  says: string
  other: string
  inwards: boolean
  points: readonly Point[]
}

/**
 * The lines to the frame as drawn: along the route the engine laid (`routes`, by key) where it
 * still joins its card and the frame, else with one bend at most.
 */
export function boundaryLinesOf(frame: Box, outside: readonly (Box & { id: string })[], lines: readonly FrameLine[], routes: Routes, labelSize: (text: string) => Size): BoundaryLine[] {
  const cards = new Map(outside.map((card) => [card.id, card]))
  return lines.flatMap((line) => {
    const card = cards.get(line.other)
    if (!card || overlaps(card, frame)) return []
    const [from, to] = line.inwards ? [card, frame] : [frame, card]
    const drawn = routes.get(line.key)
    let points: readonly Point[] = elbow(from, to)
    let path = routePath(points)
    if (drawn && joins(drawn.route, from, to)) {
      points = drawn.route
      path = routePath(points)
      if (drawn.labelAt && line.label) {
        const size = labelSize(line.label)
        path = { ...path, labelX: drawn.labelAt.x + size.width / 2, labelY: drawn.labelAt.y + size.height / 2 }
      }
    }
    // The card and the way round, and the points it runs through, for the layout in XMI (#42).
    return [{ key: line.key, ...path, label: line.label, says: line.says, other: line.other, inwards: line.inwards, points }]
  })
}
