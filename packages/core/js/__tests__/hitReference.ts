// What lies at a point of a picture, the slow way, for the core's `hit` (src/display/hit.rs) to be
// held to: every piece of the picture is asked, from the top down, by the items it paints.
import type { Piece } from '../../../../apps/web/src/scene/picture'
import type { CardData } from '../../../../apps/web/src/scene/cards'
import { flatten } from '../../../../apps/web/src/components/canvas/outlineEnds'
import { pressedTwice } from '../../../../apps/web/src/components/canvas/pressedTwice'
import { itemsIn } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import type { PictureHit } from '../index'

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type Taken = NonNullable<PictureHit['hit']>
type Part = Pick<Taken, 'part' | 'href'>

/** What the picture alone does not say. */
export interface Known {
  card: (id: string) => CardData
  /** The connections of the workspace: a flow's step and a line lifted from below are none. */
  connections: ReadonlySet<string>
  locked: boolean
}

const inside = (box: Box, at: Point) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height
const items = (piece: Piece) => [...itemsIn(piece.items)]
/** The rectangles a piece paints as one of its parts. */
const rects = (piece: Piece, ...parts: string[]): Box[] => {
  const found: Box[] = []
  const walk = (list: Piece['items'], within: boolean) => {
    for (const item of list) {
      const of = within || parts.includes((item as { part?: string }).part ?? '')
      if (item.type === 'group') walk(item.items, of)
      else if (of && item.type === 'rect') found.push(item)
    }
  }
  walk(piece.items, false)
  return found
}
/** The texts a piece paints, each with the room its line takes. */
const texts = (piece: Piece) =>
  items(piece).flatMap(({ item, x, y }) => {
    if (item.type !== 'text') return []
    const width = item.width!
    const left = item.anchor === 'end' ? item.x - width : item.anchor === 'middle' ? item.x - width / 2 : item.x
    const top = item.y - 1.1 * item.font.size
    const box = (from: number, to: number): Box => ({ x: x(from), y: y(top), width: x(to) - x(from), height: y(top + 1.5 * item.font.size) - y(top) })
    return [{ part: item.part, box: box(left, left + width), links: (item.links ?? []).map((link) => ({ href: link.href, box: box(left + link.x, left + link.x + link.width) })) }]
  })

/** Where a card is pressed to open: as large as its sign is there far out, a badge, its chip or a magnifier with the room round it. */
function openOf(piece: Piece): Box {
  const [x, y] = [piece.rect!.x + 5, piece.rect!.y + 5]
  if (!/^\d/.test(piece.as ?? '')) return { x, y, width: 24, height: 24 }
  // A card that steps back has all of it in one group.
  const [all] = piece.items
  const sign = (piece.faded && all?.type === 'group' ? all.items : piece.items).find((item) => item.part === 'open')
  const first = sign?.type === 'group' ? sign.items[0] : undefined
  if (first?.type === 'circle') return { x: first.cx - first.r, y: first.cy - first.r, width: 2 * first.r, height: 2 * first.r }
  if (first?.type !== 'group') throw new Error(`${piece.id} opens nowhere`)
  const chip = first.items[1]
  if (first.part === 'kind' && chip?.type === 'rect') return chip
  const size = (first.scale! * 24) / 0.55
  return { x, y, width: size, height: size }
}

function partOfCard(piece: Piece, at: Point): Part | undefined {
  const rect = piece.rect!
  const has = (part: string) => items(piece).some(({ item }) => item.part === part)
  if (has('pin') && Math.hypot(at.x - (rect.x + rect.width / 2), at.y - (rect.y + 2)) <= 12) return { part: 'pin' }
  if (has('open') && inside(openOf(piece), at)) return { part: 'open' }
  if (!inside(rect, at)) return rects(piece, 'figure', 'badge', 'kind').some((box) => inside(box, at)) ? {} : undefined
  const said = texts(piece)
  const link = said.flatMap(({ links }) => links).filter(({ box }) => inside(box, at)).at(-1)
  if (link) return { part: 'link', href: link.href }
  return said.some(({ part, box }) => part === 'title' && at.y >= box.y && at.y <= box.y + box.height) ? { part: 'title' } : {}
}

/** Which part of a piece takes a press at a point; none where the press goes on to what is under it. */
function partAt(piece: Piece, at: Point): Part | undefined {
  switch (piece.of) {
    case 'card':
    case 'port':
    case 'note':
      return partOfCard(piece, at)
    case 'line':
    case 'message':
    case 'frameLine':
      return rects(piece, 'label').some((box) => inside(box, at)) ? { part: 'label' } : undefined
    case 'group': {
      const said = texts(piece).filter(({ part }) => part === 'title' || part === 'type').map(({ box }) => box)
      const [left, top] = [Math.min(...said.map((b) => b.x)), Math.min(...said.map((b) => b.y))]
      const [right, bottom] = [Math.max(...said.map((b) => b.x + b.width)), Math.max(...said.map((b) => b.y + b.height))]
      return at.x >= left - 6 && at.x <= right + 6 && at.y >= top - 2 && at.y <= bottom + 2 ? { part: 'title' } : undefined
    }
    case 'fragment': {
      const operator = texts(piece).find(({ part }) => part === 'operator')!
      return inside({ ...piece.rect!, width: operator.box.width + 18, height: 20 }, at) ? { part: 'operator' } : undefined
    }
    case 'constraint':
    case 'stateChange':
      return inside(piece.box, at) ? {} : undefined
    default:
      return undefined
  }
}

const fromSegment = (at: Point, a: Point, b: Point) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const along = dx === 0 && dy === 0 ? 0 : Math.min(Math.max(((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy), 0), 1)
  return Math.hypot(at.x - (a.x + along * dx), at.y - (a.y + along * dy))
}
/** How far a point is from a line as it is drawn. */
export function fromLine(piece: Piece, at: Point): number {
  const path = piece.items[0]!
  if (path.type !== 'path') throw new Error(`${piece.id} is no line`)
  const points = flatten(path.d)
  return Math.min(...points.map((point, i) => fromSegment(at, points[Math.max(i - 1, 0)]!, point)))
}

export const isLine = (piece: Piece) => piece.of === 'line' || piece.of === 'message' || piece.of === 'frameLine'

/** `hit` of the core's kept pictures, of these pieces as they are drawn at the zoom; beside it, whether a line further up lay in reach too. */
export function hitOf(pieces: readonly Piece[], at: Point, known: Known, { zoom = 1, finger = false } = {}): PictureHit & { over: boolean } {
  const down = [...pieces].reverse()
  let found: { piece: Piece; part: Part } | undefined
  for (const piece of down) {
    const part = partAt(piece, at)
    if (!part) continue
    found = { piece, part }
    break
  }
  let over = false
  if (!found) {
    const reach = finger ? Math.max(10, 12 / zoom) : 10
    const near = down.filter(isLine).map((piece) => ({ piece, far: fromLine(piece, at) })).filter(({ far }) => far <= reach)
    const nearest = near.find(({ far }) => far === Math.min(...near.map((one) => one.far)))
    if (nearest) {
      found = { piece: nearest.piece, part: {} }
      over = near[0] !== nearest
    }
  }
  const around = pieces.filter((piece) => piece.of === 'group' && inside(piece.rect!, at))
  const size = ({ rect }: Piece) => rect!.width * rect!.height
  const frame = found?.piece.of === 'group' ? found.piece : around.reduce<Piece | undefined>((least, one) => (least && size(least) <= size(one) ? least : one), undefined)
  return { ...(found && { hit: { ...saidOf(found.piece), ...found.part, ...twiceOf(found.piece, found.part, known) } }), ...(frame && { frame: frame.thing! }), over }
}

const saidOf = ({ id, of, thing }: Piece) => ({ id, of: of as Taken['of'], ...(thing !== undefined && { thing }) })

function twiceOf(piece: Piece, { part }: Part, { card, connections, locked }: Known): Pick<Taken, 'twice'> {
  if (piece.of === 'card' || piece.of === 'port' || piece.of === 'note') {
    if (part !== undefined && part !== 'title') return {}
    const twice = pressedTwice(card(piece.thing!), { name: part === 'title', locked })
    return twice ? { twice } : {}
  }
  const form = !locked && (piece.of === 'group' || (piece.of === 'line' && connections.has(piece.thing!)))
  return form ? { twice: 'form' } : {}
}
