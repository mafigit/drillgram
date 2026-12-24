import type { DisplayItem, Paint } from './display'
import { MUTED, group, kindIcon, n, token } from './items'
import type { Box } from '../components/canvas/geometry'
import type { Drawing } from './items'
import type { Far } from './levels'
import { cardText } from './cardText'
import type { CardText, TextLook } from './cardText'
import { kindChip, openSaid, openSign, opens } from './liveSigns'
import type { SceneCard } from './scene'

// What a card has far out besides its larger name (`.is-far .object-card` in assets/main.css, #119):
// its kind as a chip on its corner and its top edge in that colour, where it opens, its text at a
// size that is read. The core has the same (packages/core src/display/far_card.rs).

/** The kind's chip on the corner: so much of it outside, its icon and its corners in its size. */
const CHIP = { out: 0.3, icon: 0.7, radius: 0.25 }
/** The badge of a box with parts, px of the screen and at the most of the diagram: how large, how far from the card's side, and beside a name that reaches down to it. */
const BADGE = { size: 24, most: 80, side: 14, sideMost: 46, under: 2 }
/** The magnifier of one without, where it has no chip: as the page has it. */
const MAGNIFIER = { from: 5, size: 24, most: 40 }
/** The edge over a card in its kind's colour, px of the screen. */
const EDGE = 3
/** A line round a card. */
const LINE = 1

/** The colour of a card's kind; what is not ours is grey. */
const edgeColour = (card: SceneCard): Paint => (card.external ? MUTED : token(`kind-${card.kind}`))
const hasEdge = (card: SceneCard) => !card.shape && kindChip(card) !== undefined

/** How much lower what a card says starts for the edge over it, which is thicker far out. */
export const underEdge = (card: SceneCard, far: Far | undefined): number => (far && hasEdge(card) ? EDGE * far.px - LINE : 0)

const badgeSize = (far: Far) => Math.min(BADGE.size * far.px, BADGE.most)
/** How much of a card's foot its badge takes. */
export const badgeRoom = (card: SceneCard, far: Far | undefined): number => (far && opens(card) && (card.parts ?? 0) > 0 ? badgeSize(far) / 2 + BADGE.under : 0)

/** How far into a card with a border the chip of its kind reaches: what starts at the left of its first line starts beside it. */
export const chipRoom = (card: SceneCard, far: Far): number => (kindChip(card) ? (1 - CHIP.out) * far.name.most + LINE : 0)

/** What a card says in Markdown, set for its room. */
export interface ReadText extends Pick<CardText, 'height' | 'at'> {
  /** It is there with all of it or not at all, as far out. */
  whole: boolean
}

/**
 * A card's Markdown in a room so wide: far out as large as it is read, or none: past what is read
 * (`Far.small`), and where a word or a table of it is wider than that. The text of a drawing is as
 * it was drawn, however small that is (J180).
 */
export function readText({ description, drawnText }: SceneCard, width: number, look: TextLook, { measure, live }: Drawing): ReadText | undefined {
  if (!description) return undefined
  const far = live?.far
  if (!far || drawnText) {
    const { height, at } = cardText(description, width, look, measure)
    return { height, whole: false, at: drawnText ? (x, y, room) => ({ ...at(x, y, room), data: { 'drawn-text': '' } }) as DisplayItem : at }
  }
  if (far.small === undefined) return undefined
  const scale = far.small / look.size
  const text = cardText(description, width / scale, look, measure)
  if (text.wide) return undefined
  return {
    whole: true,
    height: text.height * scale,
    at: (x, y, room) => {
      // A hair more, for the sums: what fits is not cut.
      const drawn = text.at(0, 0, room / scale + 1e-6)
      const from = (drawn.type === 'group' && drawn.at) || { x: 0, y: 0 }
      return { ...drawn, at: { x: x + from.x * scale, y: y + from.y * scale }, scale } as DisplayItem
    },
  }
}

/** Where a card's badge may stand, for a label to keep off it: with some room under it, as it goes lower under a long name. */
export function badgeBox(card: SceneCard, far: Far): Box | undefined {
  if (!(card.parts ?? 0)) return undefined
  const size = badgeSize(far)
  return { x: badgeLeft(card, far), y: card.y + card.height - size / 2, width: size, height: 1.5 * size }
}

/** The left end of a card's badge: at its right where it holds what stands in it, whose name is at the left. */
function badgeLeft(card: SceneCard, far: Far): number {
  const side = Math.min(BADGE.side * far.px, BADGE.sideMost)
  return card.holds ? card.x + card.width - side - badgeSize(far) : card.x + side
}

/** The upper edge of a box with corners of `r`, `high` px thick, as a border is: to nothing where its corners end. */
function upperEdge({ x, y, width }: SceneCard, r: number, high: number): string {
  const [left, right, top] = [n(x), n(x + width), n(y)]
  const outer = `M${left} ${n(y + Math.max(r, high))}V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${top}H${n(x + width - r)}A${n(r)} ${n(r)} 0 0 1 ${right} ${n(y + r)}V${n(y + Math.max(r, high))}`
  if (high >= r) return `${outer}Z`
  const [rx, ry] = [n(r - LINE), n(r - high)]
  return `${outer}H${n(x + width - LINE)}A${rx} ${ry} 0 0 0 ${n(x + width - r)} ${n(y + high)}H${n(x + r)}A${rx} ${ry} 0 0 0 ${n(x + LINE)} ${n(y + r)}Z`
}

/** How far down a card's name and its rows reach, as they are drawn. */
function footOf(items: readonly DisplayItem[]): number {
  return Math.max(-Infinity, ...items.map((item) => (item.type === 'group' && !item.at ? footOf(item.items) : item.type === 'text' && (item.part === 'title' || item.data?.feature !== undefined) ? item.y + 0.3 * item.font.size : -Infinity)))
}

/** The edge over a card in its kind's colour, `radius` its corners': under all else of it, as a person's figure stands over it. */
export const farEdge = (card: SceneCard, radius: number, far: Far): DisplayItem[] => (hasEdge(card) ? [{ type: 'path', d: upperEdge(card, radius, EDGE * far.px), fill: edgeColour(card), data: { edge: '' } }] : [])

/** The signs of a card far out, over what is drawn of it: `radius`, its corners'. */
export function farSigns(card: SceneCard, drawn: readonly DisplayItem[], radius: number, far: Far): DisplayItem[] {
  const items = card.kind === 'person' ? [] : farEdge(card, radius, far)
  const kind = kindChip(card)
  const parts = (card.parts ?? 0) > 0
  if (kind) {
    const size = far.name.most
    const [x, y] = [card.x + LINE - CHIP.out * size, card.y + LINE - CHIP.out * size]
    const r = CHIP.radius * size
    const its = token(`kind-${card.kind}`)
    const pad = (size * (1 - CHIP.icon)) / 2
    const chip = group(
      [
        { type: 'rect', x: x - LINE / 2, y: y - LINE / 2, width: size + LINE, height: size + LINE, r, fill: token('card'), stroke: token('border') },
        { type: 'rect', x, y, width: size, height: size, r, fill: its, fillOpacity: 0.14 },
        kindIcon(card.kind, x + pad, y + pad, size * CHIP.icon, its),
      ],
      { part: 'kind' },
    )
    // Without parts it opens where its chip is.
    items.push(opens(card) && !parts ? group([chip], { part: 'open', title: openSaid(card) }) : chip)
  }
  if (parts) {
    const size = badgeSize(far)
    const [x, y] = [badgeLeft(card, far), Math.max(card.y + card.height - size / 2, footOf(drawn) + BADGE.under * far.px)]
    items.push(...openSign(card, { x, y, size }, far.px))
  } else if (!kind) items.push(...openSign(card, { x: card.x + MAGNIFIER.from, y: card.y + MAGNIFIER.from, size: Math.min(MAGNIFIER.size * far.px, MAGNIFIER.most) }))
  return items
}
