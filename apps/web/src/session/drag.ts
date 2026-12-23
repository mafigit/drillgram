import { cardSize, interactionNotation, isStickyNote, notesOn, ownOf } from '@drillgram/model'
import type { InteractionLayout, Point, Size, TimingLayout, View, WorkspaceEvent } from '@drillgram/model'
import { gapsFor, guidesFor, sizesFor } from '../components/canvas/alignment'
import type { Guide } from '../components/canvas/alignment'
import type { Box } from '../components/canvas/geometry'
import { noteTarget } from '../components/canvas/notes'
import { landed, landingPlace } from './landing'
import type { LandingContext } from './landing'
import { onTheGrid } from './places'
import type { Opened } from './places'

// Dragging cards by hand (#119): what is shown while they are held and the one change that letting go
// makes. Where a card lands is landing.ts's. Plain functions of the open view and of what is drawn
// of it; the page keeps the pointer, the drawing and the glides.

/** A card held by the hand, and where that has it. */
export interface Held {
  id: string
  at: Point
}
/** A card at a place. */
export interface Placed {
  id: string
  place: Point
}

const isNote = ({ workspace }: Opened, id: string) => isStickyNote(workspace.model.objects.find((object) => object.id === id))

/** The card a sticky note at a place would be stuck on, were it let go there. */
export function cardUnderNote(opened: Opened, noteId: string, at: Point): string | undefined {
  const { view } = opened
  const cards = Object.entries(view.positions)
    .filter(([id]) => id !== noteId)
    .map(([id, p]) => ({ id, ...p, ...cardSize(view, id), note: isNote(opened, id) }))
  return noteTarget({ ...at, ...cardSize(view, noteId) }, cards)
}

/**
 * The notes stuck on dragged cards come along while the hand moves, the same way; the model
 * puts them where they land (`moveObject`). A note dragged itself is not taken along.
 */
export function notesAlong(view: View, held: readonly Held[]): Map<string, Point> {
  const dragged = new Set(held.map((card) => card.id))
  const along = new Map<string, Point>()
  for (const card of held) {
    const from = ownOf(view.positions, card.id)
    if (!from) continue
    for (const note of notesOn(view, card.id)) {
      const at = ownOf(view.positions, note)
      if (at && !dragged.has(note)) along.set(note, { x: at.x + card.at.x - from.x, y: at.y + card.at.y - from.y })
    }
  }
  return along
}

/** What is shown of cards held by the hand, besides themselves: where the one alone would land, or the several as they are, and the card a note would stick on. */
export interface DragShown {
  one?: Placed
  several?: Placed[]
  over?: string
}

/**
 * What a drag shows, `lead` the card under the hand. Nothing for a lifeline's head (J107) or its
 * band (J115): it goes to a column or a row when it is let go, no place on the grid.
 */
export function draggedCards(ctx: LandingContext, lead: string, held: readonly Held[]): DragShown | undefined {
  const { opened } = ctx
  if (isLifelines(opened.view) && !isNote(opened, lead)) return undefined
  // The preview is for one card; several dragged together each land on their own, and only
  // show where they are in line.
  const only = held.length === 1 ? held[0]! : undefined
  if (!only) return { several: held.map(({ id, at }) => ({ id, place: { ...at } })) }
  const over = isNote(opened, only.id) ? cardUnderNote(opened, only.id, only.at) : undefined
  // A note let go on a card stays right where it is let go: on anything.
  return { one: { id: only.id, place: over !== undefined ? onTheGrid(only.at) : landingPlace(ctx, only.id, only.at) }, ...(over !== undefined && { over }) }
}

/** Whether the view puts its lifelines in columns (J107) or bands (J115). */
const isLifelines = (view: View) => ['umlSequence', 'umlTiming'].includes(interactionNotation(view) ?? '')

/** A lifeline let go after a drag: it takes the column nearest to where it was let go, or its band (J115) the row. */
function lifelineDropped(view: View, { id, at }: Held, { interaction, timing }: Lifelines): WorkspaceEvent | undefined {
  const { width, height } = cardSize(view, id)
  const place = (order: readonly string[], before: number) => (before === order.indexOf(id) ? undefined : ({ type: 'lifelineMoved', view: view.id, object: id, position: before } as const))
  if (interaction) return place(interaction.order, interaction.lifelines.filter((line) => line.id !== id && line.x < at.x + width / 2).length)
  if (timing) return place(timing.order, timing.bands.filter((band) => band.id !== id && band.box.y + band.box.height / 2 < at.y + height / 2).length)
  return undefined
}

/** How the open view lays its lifelines out, where it does. */
export interface Lifelines {
  interaction?: InteractionLayout
  timing?: TimingLayout
}

/**
 * The change cards let go of make: one, however many went along. Or why none was made (`refused`);
 * neither where a lifeline goes back to its place. The change may leave all as it was: a card for
 * which there is no other place near.
 */
export function droppedCards(ctx: LandingContext, held: readonly Held[], lifelines: Lifelines = {}): { event?: WorkspaceEvent; refused?: string } {
  const { opened } = ctx
  const { view } = opened
  const [first] = held
  const only = held.length === 1 ? first : undefined
  if (first && isLifelines(view) && !isNote(opened, first.id)) {
    const event = only && lifelineDropped(view, only, lifelines)
    return event ? { event } : {}
  }
  // A sticky note let go over a card sticks on it, right there (J69). One that is stuck stays
  // stuck wherever it is moved: its pin takes it off.
  if (only && isNote(opened, only.id)) {
    const on = cardUnderNote(opened, only.id, only.at)
    if (on !== undefined && on !== ownOf(view.attached, only.id)) return { event: { type: 'noteAttached', view: view.id, note: only.id, object: on, to: onTheGrid(only.at) } }
  }
  return landed(ctx, held)
}

const boxesBut = (view: View, left: ReadonlySet<string>) =>
  Object.entries(view.positions)
    .filter(([id]) => !left.has(id))
    .map(([id, place]) => ({ ...place, ...cardSize(view, id) }))

/** What is in line with cards at the places a drag shows, and the gaps that are equal: each card dragged against those that stay. */
export function linedUp(view: View, moving: readonly Placed[]): { guides: Guide[]; gaps: Guide[] } {
  if (moving.length === 0) return { guides: [], gaps: [] }
  const others = boxesBut(view, new Set(moving.map((card) => card.id)))
  // The same line found for two cards of the group is drawn once.
  const once = (lines: Guide[]) => [...new Map(lines.map((line) => [`${line.upright} ${line.at} ${line.from} ${line.to}`, line])).values()]
  const cards = moving.map((card) => ({ ...card.place, ...cardSize(view, card.id) }))
  return { guides: once(cards.flatMap((card) => guidesFor(card, others))), gaps: once(cards.flatMap((card) => gapsFor(card, others))) }
}

/** A card being resized (J68): its box now, and whether its width and its height have changed since it was taken hold of. */
export interface Resizing {
  id: string
  box: Box
  width: boolean
  height: boolean
}

/** A step of a resize: a size counts as changed once it was another than the card has, also when it is back at that. */
export function resizing(view: View, id: string, { x, y, width, height }: Box, before?: Resizing): Resizing {
  const was = cardSize(view, id)
  const since = before?.id === id ? before : undefined
  return { id, box: { x, y, width, height }, width: (since?.width ?? false) || width !== was.width, height: (since?.height ?? false) || height !== was.height }
}

/** The cards nearby that a resized card is as wide or as tall as. A sticky note is compared with nothing. */
export function sameSizes({ workspace, view }: Opened, now: Resizing): Guide[] {
  const notes = new Set(workspace.model.objects.filter((o) => o.shape === 'stickyNote').map((o) => o.id))
  if (notes.has(now.id)) return []
  return sizesFor(now.box, boxesBut(view, new Set([now.id, ...notes])), now)
}
