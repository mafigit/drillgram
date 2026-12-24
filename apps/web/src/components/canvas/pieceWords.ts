import type { DisplayItem, Part, Room } from '../../scene/display'
import type { Box, Piece } from '../../scene/picture'
import { pointsOfRoute, routePath } from './routePath'
import { boxShape } from './shapes'
import type { BoxShape } from '@drillgram/model'

// What a piece of a picture (scene/picture.ts) says, for who does not see it painted: a screen
// reader, the keyboard on a link, a journey. The picture has its texts line by line as they are
// painted, cut where there is no room; here each is said once and whole, a list as a list, with the
// place it is painted at (CanvasThings.vue). A card's own text is Markdown, of which the picture has
// runs and no headings, lists or links: here it says only where that text stands, and the page writes
// it there as it does anywhere.

/** `whole`: more than is painted, where that is cut. `seen`: what of a written text is, where it is cut off; `scale`: how many times as large it is painted, its box before that. `title`: what a word stands for, a badge's. */
export type SaidBlock = { box: Box; part?: Part; whole?: true; title?: string } & ({ said: string } | { name: string; rows: string[] } | { written: 'text'; seen?: Box; scale?: number })

/** From a label's words to the middle of the marker beside them: the ground around the words, and the marker's half with some room. */
const LABEL_HINT = 6 + 12
/** How high the room of a label's words is near: 1.5 of its font. */
const LABEL_WORDS = 1.5 * 12

/** The parts that are signs, or stand beside a card as part of its outline: its interfaces. */
const SIGNS = new Set<Part | undefined>(['icon', 'kind', 'figure', 'pin', 'open', 'flow', 'joint', 'interfaces'])

type TextItem = Extract<DisplayItem, { type: 'text' }>
interface Line {
  part?: Part
  /** The compartment it stands in, by its name. */
  list?: string
  item: TextItem
  box: Box
}
/** A card's own text, cut off or not. */
interface Written {
  part: 'text'
  list?: undefined
  at: { x: number; y: number }
  scale: number
  clip?: Room
}
const isWritten = (one: Line | Written): one is Written => 'at' in one

const named = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).replaceAll('-', ' ')

const INSIDE = 'Inside'
const isHeading = (item: DisplayItem) => item.data?.['compartment-name'] !== undefined

function lineOf(item: TextItem, data: Piece['data'], at: { x: number; y: number }, scale: number, list?: string, within?: Part): Line {
  const { width = 0, anchor, font, middle, part = within } = item
  const left = anchor === 'end' ? item.x - width : anchor === 'middle' ? item.x - width / 2 : item.x
  const box = { x: at.x + left * scale, y: at.y + (item.y - (middle ? 0.75 : 1.1) * font.size) * scale, width: width * scale, height: 1.5 * font.size * scale }
  const of = list ?? (part === 'inside' ? INSIDE : part === 'compartment' ? (data?.shape !== 'table' ? 'Messages' : anchor === 'middle' && font.family !== 'mono' ? undefined : 'Columns') : undefined)
  return { item, box, ...(part && { part }), ...(of !== undefined && { list: of }) }
}

function linesOf(items: readonly DisplayItem[], data: Piece['data'], at = { x: 0, y: 0 }, scale = 1, list?: string, within?: Part): (Line | Written)[] {
  return items.flatMap((item): (Line | Written)[] => {
    // What a card kept as drawn shows is its picture, not its words.
    if (SIGNS.has(item.part) || isHeading(item) || item.data?.drawn !== undefined) return []
    if (item.type === 'group') {
      const from = { x: at.x + (item.at?.x ?? 0) * scale, y: at.y + (item.at?.y ?? 0) * scale }
      if (item.part === 'text') return [{ part: 'text', at: from, scale: scale * (item.scale ?? 1), ...(item.clip && { clip: item.clip }) }]
      const inside = item.data?.compartment
      // A compartment that says its name is called by it as it is written: SysML's, where it has room or not.
      const name = inside === undefined ? list : data?.sysml !== undefined || item.items.some(isHeading) ? inside : named(inside)
      // Rows there is room for not one of: a room of no height that says them.
      if (item.items.length === 0 && item.full !== undefined) return [lineOf({ type: 'text', x: 0, y: 0, text: '', full: item.full, width: item.clip?.width ?? 0, anchor: 'start', font: { family: 'sans', size: 0, weight: 400 } }, data, from, scale, name, item.part ?? within)]
      return linesOf(item.items, data, from, scale * (item.scale ?? 1), name, item.part ?? within)
    }
    return item.type === 'text' ? [lineOf(item, data, at, scale, list, within)] : []
  })
}

function around(lines: readonly Line[]): Box {
  const left = Math.min(...lines.map(({ box }) => box.x))
  const top = Math.min(...lines.map(({ box }) => box.y))
  return { x: left, y: top, width: Math.max(...lines.map(({ box }) => box.x + box.width)) - left, height: Math.max(...lines.map(({ box }) => box.y + box.height)) - top }
}

/** Whether two runs stand on one line: their letters may stand a little higher in a smaller font. */
const beside = (one: Line, other: Line) => Math.abs(one.item.y - other.item.y) < 4

/** The rows of a list: what stands on one line is one row, but the boxes inside a node, which stand side by side; one that is cut for good says those there is no room for. */
function rowsOf(lines: readonly Line[]): string[] {
  const rows: Line[][] = []
  for (const line of lines) {
    const row = line.list === INSIDE ? undefined : rows.find(([first]) => beside(first!, line))
    if (row) row.push(line)
    else rows.push([line])
  }
  return rows.flatMap((row) => {
    const cut = row.findIndex(({ item }) => item.full?.includes('\n'))
    // What stands before it, a column's key, is not in it; what follows, its type, is.
    if (cut >= 0) return [...row.slice(0, cut).map(({ item }) => item.text), row[cut]!.item.full!].join(' ').split('\n')
    return [row.map(({ item }) => item.full ?? item.text).join(' ')]
  })
}

/** The words of lines as one text: a space where a line ends, but inside a word, and between two on one line that stand apart. */
function saidOf(lines: readonly Line[]): string {
  let said = ''
  lines.forEach((line, i) => {
    const before = lines[i - 1]
    // A sign may stand between them, as the kind's does after a guillemet.
    const joined = before !== undefined && (before.item.data?.['goes-on'] !== undefined || beside(before, line) && (before.item.text.endsWith('«') || line.box.x - before.box.x - before.box.width < 0.15 * line.item.font.size))
    said += `${before && !joined ? ' ' : ''}${line.item.text}`
  })
  return said
}

/** What a card keeps clear on either side of its text (`px-3` in ObjectNode.vue, inside its border), more where its outline comes in. */
const SIDE = { border: 1, pad: 12, outline: 8 }

/** The room a card's own text is written in: as far from the right side as from the left, but for an outline that comes in more on one. */
function roomOf({ at, scale, clip }: Written, { rect, data }: Piece & { rect: Box }): SaidBlock {
  const left = at.x - rect.x
  const inset = data?.shape ? boxShape(data.shape as BoxShape, rect.width - SIDE.border, rect.height - SIDE.border)?.inset : undefined
  const side = (inset: number) => Math.max(SIDE.pad, inset + SIDE.outline)
  const right = left + (inset ? side(inset.right) - side(inset.left) : 0)
  return {
    part: 'text',
    written: 'text',
    box: { ...at, width: (rect.width - left - right) / scale, height: Math.max(0, rect.y + rect.height - at.y) / scale },
    ...(scale !== 1 && { scale }),
    ...(clip && { whole: true as const, seen: { ...clip, x: at.x + clip.x, y: at.y + clip.y } }),
  }
}

const close = (text: string) => text.replace(/\s/g, '')

/**
 * What a piece says, in the order it is painted. A card says its name, painted or not (a final
 * state's small sign has no room for it); a port has only its name, which is what it is called by.
 */
export function wordsOf(piece: Piece): SaidBlock[] {
  const { items, name, data, of, rect } = piece
  if (of === 'port') return []
  const blocks: (Written | [Line, ...Line[]])[] = []
  for (const line of linesOf(items, data)) {
    const last = blocks.at(-1)
    if (isWritten(line)) blocks.push(line)
    else if (Array.isArray(last) && last[0].list === line.list && (line.list !== undefined || (last[0].part === line.part && line.part !== undefined))) last.push(line)
    else blocks.push([line])
  }
  const unnamed = of === 'card' && name !== undefined && rect !== undefined && !blocks.some((block) => Array.isArray(block) && block[0].part === 'title')
  const said = blocks.flatMap((lines): SaidBlock[] => {
    if (!Array.isArray(lines)) return rect ? [roomOf(lines, { ...piece, rect })] : []
    const [{ part, list }] = lines
    const badge = part === 'badge' ? signsIn(piece, 'badge')[0] : undefined
    const at = { box: around(lines), ...(part && { part }), ...badge }
    if (list !== undefined) return [{ ...at, name: list, rows: rowsOf(lines) }]
    // What is cut says all of itself.
    const whole = lines.find(({ item }) => item.full !== undefined)?.item.full
    const words = whole ?? saidOf(lines)
    // A name of one long word is broken where no space is.
    return [{ ...at, ...(whole !== undefined && { whole: true as const }), said: part === 'title' && name !== undefined && close(words) === close(name) ? name : words }]
  })
  return unnamed ? [{ box: rect, part: 'title', said: name }, ...said] : said
}

/** A block of a card's words where it is painted now; `waits`: it is not, and stands where it is near. */
export type PlacedBlock = SaidBlock & { waits?: true }
/**
 * What a card says near, where it is painted far out (`now`): the same words, whatever of them is
 * painted there, and of one that is cut there alone all of it.
 */
export function placedAs(blocks: readonly SaidBlock[], now: Piece): PlacedBlock[] {
  const painted = wordsOf(now)
  return blocks.map((block): PlacedBlock => {
    const at = painted.find((one) => one.part === block.part && ('rows' in one ? one.name : undefined) === ('rows' in block ? block.name : undefined))
    if (!at) return { ...block, waits: true }
    if ('written' in block) return at
    return { ...block, box: at.box, whole: at.whole }
  })
}

/** The words of a piece as they are painted, each run on its own: the guards of a fragment, the states of a timeline, the times of an axis. */
export const runsOf = ({ items }: Piece): { box: Box; part?: Part; said: string }[] =>
  linesOf(items, undefined).flatMap((line) => (isWritten(line) ? [] : [{ box: line.box, ...(line.part && { part: line.part }), said: line.item.full ?? line.item.text }]))

/** A picture on a card: an icon by its name, or what a tooltip says of it alone. */
export interface SaidSign {
  name?: string
  title: string
  box: Box
}

/** The icons of a piece, where they are painted. */
export const signsOf = (piece: Piece) => signsIn(piece, 'icon')

function signsIn({ items }: Piece, part: 'icon' | 'badge'): SaidSign[] {
  const signs = (from: readonly DisplayItem[], at: { x: number; y: number }, scale: number): SaidSign[] =>
    from.flatMap((item): SaidSign[] => {
      const placed = ({ x, y, width, height }: Box): Box => ({ x: at.x + x * scale, y: at.y + y * scale, width: width * scale, height: height * scale })
      if (item.type === 'image') return item.part === part && item.title !== undefined ? [{ name: item.title, title: item.title, box: placed(item) }] : []
      if (item.type !== 'group') return []
      if (item.title === undefined || item.part !== part) return signs(item.items, { x: at.x + (item.at?.x ?? 0) * scale, y: at.y + (item.at?.y ?? 0) * scale }, scale * (item.scale ?? 1))
      const ground = item.items.find((one) => one.type === 'rect')
      // As it is seen: with its edge, half of which is outside of the rectangle.
      const edge = (ground?.strokeWidth ?? 0) / 2
      // One there is no picture of says its name first: "redis: not in this workspace any more".
      const name = item.part === 'icon' ? /^(.*): not in this workspace/.exec(item.title)?.[1] : undefined
      return ground ? [{ ...(name !== undefined && { name }), title: item.title, box: placed({ x: ground.x - edge, y: ground.y - edge, width: ground.width + 2 * edge, height: ground.height + 2 * edge }) }] : []
    })
  return signs(items, { x: 0, y: 0 }, 1)
}

/** Whether something of these is this part of their piece. */
export const hasPart = (items: readonly DisplayItem[], part: Part): boolean => items.some((item) => item.part === part || (item.type === 'group' && hasPart(item.items, part)))

/** What the sign says that opens a piece's box ("Open Shop, 2 parts"), where it has one. */
export function openSignOf({ items }: Piece): string | undefined {
  for (const item of items) if (item.type === 'group' && item.part === 'open') return item.title
  return undefined
}

/** What opens a box far out, where it is painted (scene/farCard.ts): the badge of one with parts, else the chip of its kind on its corner; near there is neither. */
export function openPlaceOf({ items }: Piece): { on: 'badge' | 'chip'; box: Box } | undefined {
  for (const item of items) {
    const [sign] = item.type === 'group' && item.part === 'open' ? item.items : []
    if (sign?.type === 'circle') return { on: 'badge', box: { x: sign.cx - sign.r, y: sign.cy - sign.r, width: 2 * sign.r, height: 2 * sign.r } }
    const [ground] = sign?.type === 'group' && sign.part === 'kind' ? sign.items : []
    // With its edge, half of which is outside of the rectangle.
    const edge = 0.5
    if (ground?.type === 'rect') return { on: 'chip', box: { x: ground.x - edge, y: ground.y - edge, width: ground.width + 2 * edge, height: ground.height + 2 * edge } }
  }
  return undefined
}

/** Where a frame's name is painted, with its kind under it. */
export function titleOf(piece: Piece): Box {
  const [title, type] = wordsOf(piece)
  if (!title) return piece.rect!
  const [a, b] = [title.box, type?.box ?? title.box]
  const left = Math.min(a.x, b.x)
  return { x: left, y: a.y, width: Math.max(a.x + a.width, b.x + b.width) - left, height: b.y + b.height - a.y }
}

/** Where the marker of a line's hints stands (LineHint.vue): left of its label and as many times as large as near, or where a label would be. */
export function hintPlaceOf(piece: Piece): { x: number; y: number; scale: number } {
  const label = wordsOf(piece).find(({ part }) => part === 'label')?.box
  if (label) {
    const scale = label.height / LABEL_WORDS
    return { x: label.x - LABEL_HINT * scale, y: label.y + label.height / 2, scale }
  }
  const course = piece.items.find((item) => item.type === 'path')
  if (!course) return { x: piece.box.x, y: piece.box.y, scale: 1 }
  const { labelX: x, labelY: y } = routePath(pointsOfRoute(course.d))
  return { x, y, scale: 1 }
}
