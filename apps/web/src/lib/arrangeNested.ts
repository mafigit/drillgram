import { CARD, NESTED_GAP, NESTED_HEAD, NESTED_PAD } from '@drillgram/model'
import type { Box } from '../components/canvas/geometry'

// "Arrange" on a SysML interconnection view (#103), where a part shown with its owner stands inside
// the owner's card (`nestedCards`, sysml/nesting.ts): each container's parts are laid out among
// themselves first, the deepest first; then the container is one card among the others, as large as
// its parts with the room a container keeps around them (`NESTED_PAD`, `NESTED_HEAD`), and its parts
// go where it goes; at the top it keeps the room the model wants around a container, its ports and
// their names, and so do the cards beside it. A line to a
// part is one to the card that stands for it at that level. The
// layout engine is asked once per level and never sees a part beside its container, so a container
// no longer grows around parts laid out flat. Nothing of the engine changes: it lays out cards of
// any size, as it does a frame's block (`arrangeWithGroups`).

export type ArrangeCard = Box & { id: string }
export interface ArrangeLink {
  from: string
  to: string
  label?: { width: number; height: number }
}
/** The layout engine: the cards where it puts them, each as large as it was. */
export type Arranger = (cards: ArrangeCard[], connections: ArrangeLink[]) => Promise<ArrangeCard[]>
/** How far what stands on a card's border (its ports, with their names outside it) reaches out of it on each side. */
export interface Reach {
  left: number
  top: number
  right: number
  bottom: number
}
const NONE: Reach = { left: 0, top: 0, right: 0, bottom: 0 }
/** The gap the layout engine keeps between two cards that are not connected. */
const ENGINE_GAP = 20
/**
 * The room a container laid out at the top keeps beyond its card from the layout engine's: the model
 * pushes a card nearer than `NESTED_GAP` to a container below it (`keptNestedParts`), so the engine
 * is given the container as large as that. The model reckons from what stands on their borders, so
 * every card beside a container is given with that too, as much on both sides, for its middle to
 * stay where the engine lines it up.
 */
const AROUND = Math.max(0, NESTED_GAP - ENGINE_GAP)

/**
 * The cards laid out with each container's parts inside it. `nested`: each card that stands in
 * another, by its id, the card it stands in (on the view, however deep its owner is in the model).
 * A container is laid out as one only where it and every part it holds on the view are asked; else
 * its parts are cards as any other. `reach`: what stands out of a card; `titled`: how wide a
 * container is at least, for its title (`nestedTitleWidth`).
 */
export async function arrangeNested(
  cards: readonly ArrangeCard[],
  connections: readonly ArrangeLink[],
  nested: ReadonlyMap<string, string>,
  arrange: Arranger,
  reach: (id: string) => Reach = () => NONE,
  titled: (id: string) => number = () => 0,
): Promise<ArrangeCard[]> {
  const asked = new Map(cards.map((card) => [card.id, card]))
  const partsOf = new Map<string, string[]>()
  for (const [part, container] of nested) partsOf.set(container, [...(partsOf.get(container) ?? []), part])
  /** All a container holds on the view, however deep. */
  const held = (container: string): string[] => (partsOf.get(container) ?? []).flatMap((part) => [part, ...held(part)])
  const blocks = new Set([...partsOf.keys()].filter((container) => asked.has(container) && held(container).every((part) => asked.has(part))))
  if (blocks.size === 0) return arrange([...cards], [...connections])
  /** The card a part is laid out in: the block it stands in, or none at the top. */
  const holderOf = (id: string) => {
    const container = nested.get(id)
    return container !== undefined && blocks.has(container) ? container : undefined
  }
  /** Where each card stands in the block it is laid out in, or on the view for the top. */
  const places = new Map<string, ArrangeCard>()

  /** What a card at the top is given the engine larger by: left and right, above and below; whole pixels. */
  const roomOf = (id: string) => {
    const [own, out] = [blocks.has(id) ? AROUND : 0, reach(id)]
    return { x: own + Math.ceil(Math.max(out.left, out.right)), y: own + Math.ceil(Math.max(out.top, out.bottom)) }
  }

  /** The cards of one level (a block's, or the top's), each block among them laid out first and sized around its parts. */
  async function level(holder: string | undefined): Promise<ArrangeCard[]> {
    const own = cards.filter((card) => holderOf(card.id) === holder)
    // At the top each card has room around it, which it gives back once laid out.
    const room = (id: string) => (holder === undefined ? roomOf(id) : { x: 0, y: 0 })
    const items = await Promise.all(
      own.map(async (card) => {
        const size = blocks.has(card.id) ? await block(card.id) : card
        const { x, y } = room(card.id)
        return { ...card, x: card.x - x, y: card.y - y, width: size.width + 2 * x, height: size.height + 2 * y }
      }),
    )
    const here = new Set(items.map((item) => item.id))
    /** The card at this level that stands for a card, itself or the block it is in. */
    const standing = (id: string): string | undefined => {
      for (let at: string | undefined = id; at !== undefined; at = holderOf(at)) if (here.has(at)) return at
      return undefined
    }
    const between = connections.flatMap((link) => {
      const [from, to] = [standing(link.from), standing(link.to)]
      return from !== undefined && to !== undefined && from !== to ? [{ ...link, from, to }] : []
    })
    const laid = items.length > 1 || holder === undefined ? await arrange(items, between) : items
    return laid.map((card) => {
      const { x, y } = room(card.id)
      return { ...card, x: card.x + x, y: card.y + y, width: card.width - 2 * x, height: card.height - 2 * y }
    })
  }

  /** A container as one card: its parts laid out, its size around them, each part's place in it. */
  async function block(container: string): Promise<{ width: number; height: number }> {
    const laid = await level(container)
    // Its parts with what stands on their borders, as the model sizes a container (`keptNestedParts`).
    const left = Math.min(...laid.map((card) => card.x - reach(card.id).left))
    const top = Math.min(...laid.map((card) => card.y - reach(card.id).top))
    const right = Math.max(...laid.map((card) => card.x + card.width + reach(card.id).right))
    const bottom = Math.max(...laid.map((card) => card.y + card.height + reach(card.id).bottom))
    for (const card of laid) places.set(card.id, { ...card, x: card.x - left + NESTED_PAD, y: card.y - top + NESTED_HEAD })
    return { width: Math.max(CARD.width, right - left + 2 * NESTED_PAD, titled(container)), height: Math.max(CARD.height, bottom - top + NESTED_HEAD + NESTED_PAD) }
  }

  const top = await level(undefined)
  /** A card where it lands on the view: its place in its block, from where the block lands. */
  const placed: ArrangeCard[] = []
  const put = (card: ArrangeCard, dx: number, dy: number) => {
    const at = { ...card, x: card.x + dx, y: card.y + dy }
    placed.push(at)
    for (const part of partsOf.get(card.id) ?? []) if (blocks.has(card.id)) put(places.get(part)!, at.x, at.y)
  }
  for (const card of top) put(card, 0, 0)
  return placed
}
