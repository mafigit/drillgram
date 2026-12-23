// A view while cards of it are held by a hand (#119), the slow way, for the core's `held`
// (src/display/held.rs) to be held to: all of the view laid out again with the cards where the hand
// has them, by the page's own functions of apps/web `scene/`, and drawn as any picture. What a thing
// says stays as the picture kept has it; only where things are changes.
import { framePorts, isStickyNote, ownOf, portPlace, portSide, stickyNotes } from '@drillgram/model'
import type { Point, Workspace } from '@drillgram/model'
import { tether, tetherToLine } from '../../../../apps/web/src/components/canvas/notes'
import { joins, routePath } from '../../../../apps/web/src/components/canvas/routePath'
import { boundaryLinesOf, frameLinesOf, outsideOf } from '../../../../apps/web/src/scene/frameLines'
import { boundaryOf, courseOf, enclosureOf, groupFramesOf } from '../../../../apps/web/src/scene/frames'
import type { Box, Piece } from '../../../../apps/web/src/scene/picture'
import type { SceneInput, ViewParts } from '../../../../apps/web/src/scene/scene'
import type { PictureHeld } from '../index'

type Route = { route: readonly Point[]; labelAt?: Point }
type Asked = Pick<PictureHeld, 'cards' | 'routes' | 'frameRoutes'>
export type Tethers = { note: string; from: Point; to: Point }[]

/** The routes of before, with those asked for in their place; `null`: none any more. */
function rerouted(before: ReadonlyMap<string, Route>, asked: PictureHeld['routes'] = {}): Map<string, Route> {
  const now = new Map(before)
  for (const [id, route] of Object.entries(asked)) if (route) now.set(id, route)
    else now.delete(id)
  return now
}

/** What a view is drawn from with cards held, from what it is drawn from without. */
export function heldPartsOf(ws: Workspace, viewId: string, input: SceneInput, kept: ViewParts, asked: Asked): { parts: ViewParts; tethers: Tethers; input: SceneInput } {
  const { view, sequence, lines } = kept
  const { labelSize } = input
  const held = new Map(asked.cards.filter(({ card }) => kept.boxes.has(card)).map((one) => [one.card, one]))
  const boxes = new Map(kept.boxes)
  for (const [id, { at, size }] of held) boxes.set(id, { ...boxes.get(id)!, ...size, x: at.x, y: at.y })

  /** How far a card is from where it was; none said of one with another size. */
  const by = (id: string): Point | undefined => {
    const [was, now] = [kept.boxes.get(id)!, boxes.get(id)!]
    return was.width === now.width && was.height === now.height ? { x: now.x - was.x, y: now.y - was.y } : undefined
  }
  /** Where a line's route has to join it: where it lands, if that is said. */
  const placed = (id: string): Box => ({ ...boxes.get(id)!, ...held.get(id)?.lands })
  const given = rerouted(input.routes, asked.routes)
  /** A line's route now, and the boxes it runs between; a route that no longer joins its cards is none. */
  const running = (line: { id: string; from: string; to: string }): { route?: Route; from: Box; to: Box } => {
    const [from, to] = [boxes.get(line.from)!, boxes.get(line.to)!]
    const route = given.get(line.id)
    const [a, b] = [by(line.from), by(line.to)]
    if (!Object.hasOwn(asked.routes ?? {}, line.id) && a && b && a.x === b.x && a.y === b.y) {
      const along = ({ x, y }: Point) => ({ x: x + a.x, y: y + a.y })
      return { from, to, ...(route && { route: { route: route.route.map(along), ...(route.labelAt && { labelAt: along(route.labelAt) }) } }) }
    }
    const [there, here] = [placed(line.from), placed(line.to)]
    return route && joins(route.route, there, here) ? { route, from: there, to: here } : { from, to }
  }
  const drawn = lines.filter((line) => boxes.has(line.from) && boxes.has(line.to)).map((line) => ({ line, ...running(line) }))
  const routes = new Map(drawn.flatMap(({ line, route }) => (route ? [[line.id, route]] : [])))

  const frame = boundaryOf(ws, viewId, boxes, lines, routes, labelSize, sequence)
  // The opened box's ports go with its frame, but for one in the hand.
  const sides = new Map(kept.cards.map((card) => [card.id, card.data.portSide]))
  const ports = new Set<string>()
  if (frame && !sequence)
    for (const id of framePorts(ws, viewId)) {
      const [box, wanted] = [boxes.get(id), ownOf(view.positions, id)]
      if (!box || !wanted || held.has(id)) continue
      const at = portPlace(frame, box, wanted)
      boxes.set(id, { ...at, width: box.width, height: box.height })
      sides.set(id, portSide(frame, boxes.get(id)!))
      ports.add(id)
    }
  const cards = kept.cards.map((card) => {
    const { x, y, width, height } = boxes.get(card.id)!
    return { ...card, position: { x, y }, width, height, data: ports.has(card.id) ? { ...card.data, portSide: sides.get(card.id) } : card.data }
  })
  const shapes = new Map(cards.map((card) => [card.id, card.data.shape]))
  // Again for all, as a port may have gone with the frame; the frame goes round no line of a port.
  const courses = drawn.map(({ line }) => {
    const { route, from, to } = running(line)
    const routed = route && joins(route.route, from, to) ? route : undefined
    return { line, points: courseOf(line, from, to, new Map(routed && [[line.id, routed]]), (id) => shapes.get(id)), corner: routed?.labelAt }
  })
  const frameRoutes = rerouted(input.frameRoutes, asked.frameRoutes)
  const parts: ViewParts = {
    ...kept,
    cards,
    boxes,
    frame,
    enclosure: enclosureOf(ws, viewId, frame, boxes),
    groups: groupFramesOf(view, Object.fromEntries(boxes), stickyNotes(ws)),
    frameLines: frame ? boundaryLinesOf(frame, outsideOf(ws, viewId, boxes), frameLinesOf(ws, viewId, cards, lines), frameRoutes, labelSize) : [],
    courses,
  }
  return { parts, tethers: input.reader.notesHidden ? [] : tethersOf(ws, parts), input: { ...input, routes, frameRoutes } }
}

/** `tethersOf`, but that a constraint on a line is tied to the line as it is drawn. */
function tethersOf(ws: Workspace, { view, boxes, courses }: ViewParts): Tethers {
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const stuck = Object.entries(view.attached ?? {}).flatMap(([note, on]) => {
    const [a, b] = [boxes.get(note), boxes.get(on)]
    const line = isStickyNote(objects.get(note)) && a && b ? tether(a, b) : undefined
    return line ? [{ note, ...line }] : []
  })
  const onLines = [...boxes].flatMap(([id, box]) => {
    const uml = objects.get(id)?.uml
    const course = uml?.metaclass === 'Constraint' && uml.connection !== undefined ? courses.find(({ line }) => line.id === uml.connection) : undefined
    const middle = course && routePath(course.points)
    const line = middle && tetherToLine(box, { x: middle.labelX, y: middle.labelY })
    return line ? [{ note: id, ...line }] : []
  })
  return [...stuck, ...onLines]
}

/** The numbers of a path go two and two, but for a line straight along or down and an arc; those of a
 *  small letter are said from where the path is and stay. */
function pathBy(d: string, by: Point): string {
  let [command, at] = ['', 0]
  return d.replace(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g, (token) => {
    if (/^[A-Za-z]$/.test(token)) {
      ;[command, at] = [token, 0]
      return token
    }
    const i = at++
    if (command !== command.toUpperCase()) return token
    const along = command === 'H' ? by.x : command === 'V' ? by.y : command === 'A' ? [0, 0, 0, 0, 0, by.x, by.y][i % 7]! : i % 2 ? by.y : by.x
    return String(Number(token) + along)
  })
}

/** A piece as it is, so far to the right and down. */
export function shifted(piece: Piece, by: Point): Piece {
  const to = <T extends Point>(at: T): T => ({ ...at, x: at.x + by.x, y: at.y + by.y })
  const items = (list: Piece['items']): Piece['items'] =>
    list.map((item) => {
      switch (item.type) {
        case 'group':
          return item.at ? { ...item, at: to(item.at) } : { ...item, items: items(item.items) }
        case 'shape':
          return { ...item, at: to(item.at) }
        case 'path':
          return item.at ? { ...item, at: to(item.at) } : { ...item, d: pathBy(item.d, by) }
        case 'circle':
          return { ...item, cx: item.cx + by.x, cy: item.cy + by.y }
        case 'line':
          return { ...item, x1: item.x1 + by.x, y1: item.y1 + by.y, x2: item.x2 + by.x, y2: item.y2 + by.y }
        default:
          return to(item)
      }
    })
  return { ...piece, box: to(piece.box), ...(piece.rect && { rect: to(piece.rect) }), items: items(piece.items) }
}

const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/g
/** Where two values are not the same but for a hair of a number, those in a path too. */
export function apart(a: unknown, b: unknown, where = '', hair = 1e-6): string | undefined {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < hair ? undefined : `${where}: ${a} ≠ ${b}`
  if (typeof a === 'string' && typeof b === 'string') {
    if (a === b) return undefined
    const [as, bs] = [a.match(NUMBER) ?? [], b.match(NUMBER) ?? []]
    const close = where.endsWith('.d') && a.replace(NUMBER, '#') === b.replace(NUMBER, '#') && as.every((one, i) => Math.abs(Number(one) - Number(bs[i])) < hair)
    return close ? undefined : `${where}: ${a} ≠ ${b}`
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b ? undefined : `${where}: ${JSON.stringify(a)?.slice(0, 200)} ≠ ${JSON.stringify(b)?.slice(0, 200)}`
  const [one, other] = [a as Record<string, unknown>, b as Record<string, unknown>]
  for (const key of new Set([...Object.keys(one), ...Object.keys(other)])) {
    const found = apart(one[key], other[key], `${where}.${key}`, hair)
    if (found) return found
  }
  return undefined
}

