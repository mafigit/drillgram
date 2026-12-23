import { NESTED_HEAD, cardSize, cardsWithin, frameBoxes, framePorts, isPort, nestedCards, ownOf, stickyNotes } from '@drillgram/model'
import type { Point, View, Workspace } from '@drillgram/model'
import type { Routes as EngineAnswer } from 'tidy-layout'
import type { Box } from '../components/canvas/geometry'
import { boundaryNameBox, groupNameBox, namesInTheWay } from '../components/canvas/frameNames'
import type { Measure } from '../components/canvas/frameNames'
import { GROUP_STYLE } from '../components/canvas/groupStyles'
import { portRequest } from '../components/canvas/portRoutes'
import { framesOff } from '../components/canvas/routeLabels'
import type { FrameLines } from '../components/canvas/routeLabels'
import { frameAround, frameTag, framedOf, linesInside } from './frames'
import type { LabelSize } from './frames'
import type { ViewLine } from './lines'

// What the layout engine is asked to lay a view's lines for (#112): the cards in the way, the names
// of frames, the lines with their labels' sizes, and the frames whose lines the labels keep off.
// The engine itself, on the page or in a worker, stays the platform's; its answer comes back to
// `finish`. The frame of the opened box goes round the lines inside it too, known only once they
// are laid: so it is asked twice where they took the frame further (`grown`).

/** The frames around cards (groups), with the cards where `changed` puts them: each frame, where its name is drawn, and the cards it holds at any depth (J79). */
export function groupFramesAt(view: View, notes: ReadonlySet<string>, changed: Record<string, Point>, textWidth: Measure): { frame: Box; name: Box; cards: Set<string> }[] {
  const groups = view.groups ?? []
  const boxes = frameBoxes(view, changed, notes)
  return groups.flatMap((group) => {
    const frame = boxes.get(group.id)
    const style = group.style && GROUP_STYLE[group.style]
    if (!frame) return []
    const name = groupNameBox(frame, { name: group.name, type: group.type, icon: style?.icon !== undefined }, textWidth)
    return [{ frame, name, cards: new Set(cardsWithin(groups, group.id)) }]
  })
}

/** What a line's label keeps off: the cards and the names of frames, and for a line (its id) the frames' lines it may not lie across. */
export interface LabelObstacles {
  obstacles: readonly Box[]
  keepOff: (line: string) => readonly Box[]
}
/** Laid lines: per line its route and the place of its label. */
export type LaidLines = Map<string, { route: readonly Point[]; labelAt?: Point }>
/** The lines as laid, and what their labels keep off. */
export interface Laid {
  found: LaidLines
  around: LabelObstacles
}

/** How a platform measures: a line's label, and a text in a CSS font (the names of frames). */
export interface RouteMeasure {
  labelSize: LabelSize
  textWidth: Measure
}

/** What the engine is asked for one frame of the opened box: the request, the frames' lines the labels keep off, and how its answer reads. */
export interface RouteAsk {
  request: { cards: (Box & { id: string })[]; connections: { from: string; to: string; fromSide?: string; toSide?: string; label?: { width: number; height: number } }[] }
  keepOff: FrameLines
  finish: (answer: EngineAnswer) => Laid
}

/** What a view's lines are laid for. */
export interface RouteRequest {
  /** The ask for the frame of the opened box (none without one). */
  ask: (frame?: Box) => RouteAsk
  /** The frame round the cards inside alone: asked with first. */
  first?: Box
  /** The frame once the lines inside are laid, where they take it further: asked with again. */
  grown: (laid: Laid) => Box | undefined
  /** Where each routed line's cards stand, as the canvas draws them. */
  ends: Map<string, readonly [Box, Box]>
}

/**
 * What the layout engine is asked to lay the lines `lines` of the view `viewId` of `ws` for; none
 * where no line is to be laid. `moved`: a card being dragged counts at the place it would land
 * on, and what goes with it (its ports, what it holds) with it.
 */
export function routeRequestOfView(ws: Workspace, viewId: string, lines: readonly ViewLine[], measure: RouteMeasure, moved?: { id: string; place: Point }): RouteRequest | undefined {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) throw new Error(`routeRequestOfView: no view ${viewId}`)
  if (lines.length === 0) return undefined
  const { labelSize, textWidth } = measure
  // A port on its owner's border (J109, J140) is routed to as its owner's card stays in the way,
  // and a container (SysML 4/10) by its head, around what it holds (portRoutes.ts). A sticky note
  // on a card is no card to route around (J69): it may lie over anything; nor is a port of the
  // opened box, on its frame.
  const onFrame = new Set(framePorts(ws, viewId))
  const isAttached = (id: string) => ownOf(view.attached, id) !== undefined || onFrame.has(id)
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const owners = new Map(Object.entries(view.attached ?? {}).filter(([id, on]) => isPort(objects.get(id)) && !onFrame.has(id) && Object.hasOwn(view.positions, on)))
  const containers = nestedCards(ws, view)
  const places = Object.fromEntries(Object.entries(view.positions).filter(([id]) => owners.has(id) || !isAttached(id)))
  if (moved && Object.hasOwn(places, moved.id)) {
    const was = places[moved.id]!
    const [dx, dy] = [moved.place.x - was.x, moved.place.y - was.y]
    const moves = (id: string): boolean => id === moved.id || (owners.has(id) ? moves(owners.get(id)!) : containers.has(id) && moves(containers.get(id)!))
    for (const [id, at] of Object.entries(places)) if (moves(id)) places[id] = { x: at.x + dx, y: at.y + dy }
  }
  // A connector of such a note runs straight, from card to card.
  const placed = lines.filter((line) => Object.hasOwn(places, line.from) && Object.hasOwn(places, line.to))
  if (placed.length === 0) return undefined
  const placedCards = Object.entries(places).map(([id, p]) => ({ id, ...p, ...cardSize(view, id) }))
  const portAsked = portRequest(placedCards, placed, { owners, containers, head: NESTED_HEAD })
  const routed = placed.filter((_, i) => portAsked.ends[i] !== undefined)
  const drawnOf = placed.flatMap((_, i) => (portAsked.ends[i] !== undefined ? [i] : []))
  if (routed.length === 0) return undefined
  const cards = portAsked.cards
  const connections = routed.map((line, i) => ({ ...portAsked.ends[drawnOf[i]!]!, label: line.label ? labelSize(line.label) : undefined }))
  // The names of the frames are in the way of the lines as cards are, and of the labels (J42,
  // J79): the frames around cards where the cards are routed, and the frame of the opened box.
  // A line still crosses a frame, into it and out of it; its label stands inside the frame or
  // outside, not across the frame's line, unless the frame holds both its ends.
  const groups = groupFramesAt(view, stickyNotes(ws), moved ? { [moved.id]: moved.place } : {}, textWidth)
  const opened = framedOf(ws, viewId)
  const inside = opened ? placedCards.filter((card) => opened.sizes(card.id) && !owners.has(card.id)) : []
  // Per line the frames that hold both its ends, by the frames each card is in: not every frame
  // asked for every line.
  const framesOf = new Map<string, number[]>()
  groups.forEach((group, i) => group.cards.forEach((id) => (framesOf.get(id) ?? framesOf.set(id, []).get(id)!).push(i)))
  const holding = routed.map((line) => {
    const to = framesOf.get(line.to)
    return to ? (framesOf.get(line.from) ?? []).filter((i) => to.includes(i)) : []
  })
  const indexOf = new Map(routed.map((line, i) => [line.id, i]))
  const ask = (frame?: Box): RouteAsk => {
    const about = opened?.about
    const boundaryName = frame && about ? [boundaryNameBox(frame, { name: about.name, kind: frameTag(about), instances: about.instances }, textWidth)] : []
    const names = namesInTheWay([...groups.map((group) => group.name), ...boundaryName], cards)
    const isInside = opened?.isInside
    const keepOff: FrameLines =
      frame && isInside
        ? { frames: [...groups.map((group) => group.frame), frame], holding: holding.map((inside, i) => (isInside(routed[i]!.from) && isInside(routed[i]!.to) ? [...inside, groups.length] : inside)) }
        : { frames: groups.map((group) => group.frame), holding }
    const obstacles = [...cards, ...names.map((box, i) => ({ id: `\u0000name ${i}`, ...box }))]
    const finish = (answer: EngineAnswer): Laid => ({
      found: new Map(routed.map((line, i) => [line.id, { route: portAsked.drawn(drawnOf[i]!, answer.routes[i] ?? []), labelAt: answer.labels[i] ?? undefined }])),
      around: { obstacles, keepOff: (line) => (indexOf.has(line) ? framesOff(keepOff, indexOf.get(line)!) : []) },
    })
    return { request: { cards: obstacles, connections }, keepOff, finish }
  }
  // The frame is drawn around the lines and labels inside it too: where they run is known after
  // routing. So once more where they took the frame further than its cards.
  const first = opened && frameAround(inside, [])
  const grown = (laid: Laid) => {
    if (!opened || !first) return undefined
    const drawn = frameAround(inside, linesInside(lines, opened.sizes, (line) => laid.found.get(line.id), labelSize))
    return drawn.x !== first.x || drawn.y !== first.y || drawn.width !== first.width || drawn.height !== first.height ? drawn : undefined
  }
  // Where each line's cards stand now, as the canvas draws them.
  const at = new Map(placedCards.map((card) => [card.id, card]))
  return { ask, first, grown, ends: new Map(routed.map((line) => [line.id, [at.get(line.from)!, at.get(line.to)!] as const])) }
}
