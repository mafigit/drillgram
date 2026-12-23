import { CARD, ENCLOSING_FRAME, FRAME, enclosingOf, frameBoxes, framePorts, holdsCard, isStickyNote, outsideNameBox, plainSysmlKeyword, portNameOutside, sysmlTitle } from '@drillgram/model'
import type { BoxShape, ElementKind, ModelObject, Point, Size, SysmlElement, View, ViewGroup, Workspace } from '@drillgram/model'
import { elbow, loopOf } from '../components/canvas/geometry'
import type { Box } from '../components/canvas/geometry'
import { GROUP_STYLE } from '../components/canvas/groupStyles'
import { tether, tetherToLine } from '../components/canvas/notes'
import { toOutlines } from '../components/canvas/outlineEnds'
import { joins, routePath } from '../components/canvas/routePath'
import { KIND_LABEL } from './kinds'
import type { ViewLine } from './lines'

// The frames a view draws (#112): the frame of the opened box (C4's boundary), the box around it
// (J96), the frames of groups (J79) and the lines from sticky notes (J69). Each goes around the
// cards where they stand now, a dragged one too: they come in as boxes by card.

/** The cards where they stand now, by id, in the order they are drawn. */
export type CardBoxes = ReadonlyMap<string, Box>
/** The lines as the engine laid them: by line, its route and where its label goes. */
export type Routes = ReadonlyMap<string, { route: readonly Point[]; labelAt?: Point }>
/** The size of a line's label. */
export type LabelSize = (text: string) => Size

/** What a frame says the box is, beside its name: its SysML keyword («part def»), else its kind ("[Container]"). */
export function frameTag(box: { kind: ElementKind; sysml?: SysmlElement; uml?: object }): string {
  return plainSysmlKeyword(box) ?? `[${KIND_LABEL[box.kind]}]`
}

/** The object the open view is about when it is drawn as a frame, and what is inside it. */
export interface Framed {
  about: ModelObject
  isInside: (id: string) => boolean
  /** What the frame is drawn around: its cards, no sticky note (J69). */
  sizes: (id: string) => boolean
  /** The box a box is a part of. */
  parentOf: (id: string) => string | undefined
}

/** The box the view `viewId` of `ws` is about, drawn as a frame around its parts; none on a view about no box. */
export function framedOf(ws: Workspace, viewId: string): Framed | undefined {
  const view = ws.views.find((v) => v.id === viewId)
  if (view?.scope === undefined) return undefined
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const about = objects.get(view.scope)
  if (!about) return undefined
  // Its parts; inside a deployment node also what is deployed in it (J83).
  const isInside = (id: string) => holdsCard(ws, viewId, id)
  // A SysML view shows what it exposes (SysML 8/10): where that is none of its box's own, the box
  // is no frame around it, which would stand empty over its cards.
  if (view.sysml !== undefined && !Object.keys(view.positions).some(isInside)) return undefined
  return { about, isInside, sizes: (id: string) => isInside(id) && !isStickyNote(objects.get(id)), parentOf: (id: string) => objects.get(id)?.parent }
}

/**
 * What runs between two cards inside the frame is inside too: the connector's line (its points)
 * and its label. The frame is drawn around them as around its cards.
 */
export function linesInside(lines: readonly ViewLine[], isInside: (id: string) => boolean, routeOf: (line: ViewLine) => { route: readonly Point[]; labelAt?: Point } | undefined, labelSize: LabelSize): Box[] {
  const found: Box[] = []
  for (const line of lines) {
    if (!isInside(line.from) || !isInside(line.to)) continue
    const drawn = routeOf(line)
    for (const point of drawn?.route ?? []) found.push({ ...point, width: 0, height: 0 })
    if (drawn?.labelAt && line.label) found.push({ ...drawn.labelAt, ...labelSize(line.label) })
  }
  return found
}

/**
 * The frame of the opened box around its cards and what runs between them (`linesInside`). With
 * nothing inside yet it stands where the first card will.
 */
export function frameAround(cards: readonly Box[], lines: readonly Box[]): Box {
  const all = [...(cards.length > 0 ? cards : [{ x: 40, y: 40, ...CARD }]), ...lines]
  const left = Math.min(...all.map((card) => card.x)) - FRAME.side
  const top = Math.min(...all.map((card) => card.y)) - FRAME.top
  const right = Math.max(...all.map((card) => card.x + card.width)) + FRAME.side
  const bottom = Math.max(...all.map((card) => card.y + card.height)) + FRAME.bottom
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The frame of the opened box: its name and what it is, where it stands. */
export interface Boundary extends Box {
  name: string
  kind: ElementKind
  tag: string
  instances?: string
}

/**
 * The frame of the box the view is about (C4's boundary), around its parts where they stand now
 * (`boxes`) and what runs between them. As a sequence diagram (J97, `sequence`): around the
 * participants inside the box and their lifelines, as the sequence lays them out; none without any.
 */
export function boundaryOf(ws: Workspace, viewId: string, boxes: CardBoxes, lines: readonly ViewLine[], routes: Routes, labelSize: LabelSize, sequence?: { boundary?: Box }): Boundary | undefined {
  const framed = framedOf(ws, viewId)
  if (!framed) return undefined
  const { about, sizes } = framed
  if (sequence) {
    const around = sequence.boundary
    return around && { name: about.name, kind: about.kind, tag: frameTag(about), instances: about.instances, ...around }
  }
  // The box's own ports stand on its frame (J109), not in it: the frame is around the rest.
  const ports = new Set(framePorts(ws, viewId))
  const within = (id: string) => sizes(id) && !ports.has(id)
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const inner = [...boxes].filter(([id]) => within(id))
  // The names of their ports that stand outside them (SysML) are inside it too.
  const names = inner.flatMap(([id, box]) => {
    const port = objects.get(id)
    const owner = port?.parent === undefined ? undefined : boxes.get(port.parent)
    return port && owner && portNameOutside(port) ? [outsideNameBox(owner, box, sysmlTitle(port.name, port.sysml))] : []
  })
  const cards = [...inner.map(([, box]) => box), ...names]
  return { name: about.name, kind: about.kind, tag: frameTag(about), instances: about.instances, ...frameAround(cards, linesInside(lines, within, (line) => routes.get(line.id), labelSize)) }
}

/** The box around the opened one (J96): its name and what it is, its members, where it stands. */
export interface Enclosure extends Box {
  name: string
  kind: ElementKind
  tag: string
  members: Set<string>
}

/**
 * The box around the opened one (J96, the book's Fig 5-4): a dashed boundary around the frame
 * and the cards of its other parts, as C4 draws the software system around a container's
 * components. Everything else stands outside it; the model keeps it so (`enclosingStaysClear`).
 */
export function enclosureOf(ws: Workspace, viewId: string, frame: Box | undefined, boxes: CardBoxes): Enclosure | undefined {
  const around = frame && enclosingOf(ws, viewId)
  if (!frame || !around) return undefined
  const members = new Set(around.members)
  const all = [frame, ...[...boxes].filter(([id]) => members.has(id)).map(([, box]) => box)]
  const x = Math.min(...all.map((b) => b.x)) - ENCLOSING_FRAME.side
  const y = Math.min(...all.map((b) => b.y)) - ENCLOSING_FRAME.top
  const right = Math.max(...all.map((b) => b.x + b.width)) + ENCLOSING_FRAME.side
  const bottom = Math.max(...all.map((b) => b.y + b.height)) + ENCLOSING_FRAME.bottom
  return { name: around.box.name, kind: around.box.kind, tag: frameTag(around.box), members, x, y, width: right - x, height: bottom - y }
}

/**
 * The frames of a view's groups (J79), each around its cards where they stand now (`boxes`) and
 * the frames in it (`frameBoxes`); an outer frame first, so that it is drawn under those in it.
 */
export function groupFramesOf(view: View, boxes: Readonly<Record<string, Box>>, notes: ReadonlySet<string>) {
  const groups = view.groups ?? []
  const framed = frameBoxes(view, boxes, notes)
  const depth = (group: ViewGroup): number => {
    let found = 0
    for (let at = group.parent; at !== undefined && found < groups.length; at = groups.find((g) => g.id === at)?.parent) found++
    return found
  }
  return groups
    .flatMap((group) => {
      const box = framed.get(group.id)
      if (!box) return []
      const style = group.style && { id: group.style, ...GROUP_STYLE[group.style] }
      // A colour of its own goes over its style's (J86); one without an opacity has a light fill.
      const colour = group.colour
      const opacity = group.opacity ?? (colour ? 10 : undefined)
      return [{ id: group.id, name: group.name, type: group.type, style, colour, opacity, parent: group.parent, depth: depth(group), members: group.members, ...box }]
    })
    .sort((a, b) => a.depth - b.depth)
}

/**
 * The points a line runs through, from the outline of one card to the other's: along the route
 * the engine laid when it fits the cards, else with one bend, and back to the card it comes from
 * in a loop (canvas/ConnectionEdge.vue).
 */
export function courseOf(line: { id: string; from: string; to: string }, from: Box, to: Box, routes: Routes, shapeOf: (id: string) => BoxShape | undefined): Point[] {
  const drawn = routes.get(line.id)
  const routed = drawn !== undefined && joins(drawn.route, from, to)
  if (!routed && line.from === line.to) return loopOf(from)
  return toOutlines(routed ? drawn.route : elbow(from, to), { ...from, shape: shapeOf(line.from) }, { ...to, shape: shapeOf(line.to) })
}

/**
 * The lines from sticky notes (J69): from a note to the card it is stuck on, and from a
 * constraint on a line (#42) to the middle of that line, where the view shows both; under the
 * cards, where they stand now. A port (J109) stands on its box's border: no line.
 */
export function tethersOf(ws: Workspace, viewId: string, boxes: CardBoxes, lines: readonly ViewLine[], routes: Routes): { note: string; from: Point; to: Point }[] {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) return []
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const stuck = Object.entries(view.attached ?? {}).flatMap(([note, on]) => {
    if (!isStickyNote(objects.get(note))) return []
    const [a, b] = [boxes.get(note), boxes.get(on)]
    const line = a && b ? tether(a, b) : undefined
    return line ? [{ note, ...line }] : []
  })
  const shapeOf = (id: string) => objects.get(id)?.shape
  const onLines = [...boxes.keys()].flatMap((id) => {
    const uml = objects.get(id)?.uml
    const on = uml?.metaclass === 'Constraint' ? uml.connection : undefined
    const link = on === undefined ? undefined : lines.find((one) => one.id === on)
    const [note, from, to] = [boxes.get(id), link && boxes.get(link.from), link && boxes.get(link.to)]
    if (!link || !note || !from || !to) return []
    const middle = routePath(courseOf(link, from, to, routes, shapeOf))
    const line = tetherToLine(note, { x: middle.labelX, y: middle.labelY })
    return line ? [{ note: id, ...line }] : []
  })
  return [...stuck, ...onLines]
}
