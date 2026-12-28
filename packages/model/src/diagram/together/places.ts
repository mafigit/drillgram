import type { WorkspaceEvent } from '../events'
import { arrangeView, cardSize, freePlaceNear, moveObject, resizeCard } from '../workspace'
import type { Point, Size, View, Workspace } from '../workspace'
import type { Shot } from './facts'

// A place that is taken by now (bringTogether.ts): the second side put a card where the first has
// another one since. The card goes to the free place nearest to the one it was put at, and the
// change says that place in the log of both, as it says the id a thing has there: whoever plays the
// log needs no rule for it. The core has the same in packages/core/src/together/places.rs.

/** A card that went elsewhere than its own side put it. */
export interface Moved {
  /** The view and the box, by their ids in the second side's own workspace. */
  view: string
  object: string
  wanted: Point
}

const findView = (ws: Workspace, id: string): View | undefined => ws.views.find((view) => view.id === id)
const sameAt = (a: Point | undefined, b: Point | undefined) => a !== undefined && b !== undefined && a.x === b.x && a.y === b.y
const at = (view: View | undefined, object: string): Point | undefined => (view && Object.hasOwn(view.positions, object) ? view.positions[object] : undefined)
const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height

/**
 * A change with the places it gives said as those that are free in the workspace it comes to
 * (`there`), where its own side did it (from `own` to `done`) and it would be refused there. `event`
 * is the change as made, `now` the same with the ids of `there`. A card with no free place near
 * keeps the one it says; it does not fit then.
 */
export function landed(event: WorkspaceEvent, now: WorkspaceEvent, own: Workspace, done: Workspace, there: Workspace, moved: Moved[]): WorkspaceEvent {
  if (event.type === 'objectsMoved' && now.type === 'objectsMoved') return movesLanded(event, now, done, there, moved)
  if (event.type === 'viewArranged' && now.type === 'viewArranged') return arrangementLanded(event, now, done, there, moved)
  if (event.type === 'cardResized' && now.type === 'cardResized') {
    const to = sizeLanded(event.view, event.object, event, now.view, now.object, own, done, there, moved)
    return to ? { ...now, to } : now
  }
  if (event.type === 'objectEdited' && now.type === 'objectEdited' && event.card && now.card) {
    const to = sizeLanded(event.card.view, event.object, event.card, now.card.view, now.object, own, done, there, moved)
    return to ? { ...now, card: { ...now.card, to } } : now
  }
  return now
}

type Of<T extends WorkspaceEvent['type']> = Extract<WorkspaceEvent, { type: T }>

function movesLanded(event: Of<'objectsMoved'>, now: Of<'objectsMoved'>, done: Workspace, there: Workspace, moved: Moved[]): WorkspaceEvent {
  const mine = findView(done, event.view)
  const alone = new Set(now.moves.map((move) => move.object))
  let ws = there
  let changed = false
  const moves = now.moves.map((move, i) => {
    const { object, to } = event.moves[i]!
    const next = moveObject(ws, now.view, move.object, move.to, alone)
    if (at(findView(ws, now.view), move.object) && sameAt(at(mine, object), to) && !sameAt(at(findView(next, now.view), move.object), to)) {
      const free = freePlaceNear(ws, now.view, move.object, to)
      if (free) {
        moved.push({ view: event.view, object, wanted: to })
        changed = true
        ws = moveObject(ws, now.view, move.object, free, alone)
        return { ...move, to: free }
      }
    }
    ws = next
    return move
  })
  return changed ? { ...now, moves } : now
}

function arrangementLanded(event: Of<'viewArranged'>, now: Of<'viewArranged'>, done: Workspace, there: Workspace, moved: Moved[]): WorkspaceEvent {
  const [mine, view] = [findView(done, event.view), findView(there, now.view)]
  if (!mine || !view || !event.cards.every(({ object, to }) => sameAt(at(mine, object), to)) || !now.cards.every(({ object }) => at(view, object))) return now
  if (arrangeView(there, now.view, now.cards) !== there) return now
  // One card after the other, among those that stay and those that have their place already.
  const listed = new Set(now.cards.map(({ object }) => object))
  const positions = Object.fromEntries(Object.entries(view.positions).filter(([id]) => !listed.has(id)))
  const sizes = { ...view.sizes }
  const cards = now.cards.map((card, i) => {
    const free = freePlaceNear({ ...there, views: there.views.map((v) => (v === view ? { ...view, positions, sizes } : v)) }, now.view, card.object, card.to, card.size) ?? card.to
    positions[card.object] = free
    sizes[card.object] = card.size
    if (sameAt(free, card.to)) return card
    moved.push({ view: event.view, object: event.cards[i]!.object, wanted: card.to })
    return { ...card, to: free }
  })
  return { ...now, cards }
}

/** Where a card goes that its own side made larger or smaller, where that is refused; nothing where it is not. */
function sizeLanded(view: string, object: string, { size, to }: { size: Size; to?: Point }, viewThere: string, objectThere: string, own: Workspace, done: Workspace, there: Workspace, moved: Moved[]): Point | undefined {
  const [mine, had] = [findView(done, view), findView(there, viewThere)]
  const from = at(had, objectThere)
  if (!mine || !had || !from || !at(mine, object) || !sameSize(cardSize(mine, object), size)) return undefined
  const wanted = to ?? from
  const next = findView(resizeCard(there, viewThere, objectThere, size, to), viewThere)!
  if (sameSize(cardSize(next, objectThere), size) && sameAt(at(next, objectThere), wanted)) return undefined
  const free = freePlaceNear(there, viewThere, objectThere, wanted, size)
  if (free) moved.push({ view, object, wanted: to ?? at(findView(own, view), object)! })
  return free
}

/** A change without the places it gives cards: each log may have its own (`landed`). */
export function withoutPlaces(event: WorkspaceEvent): WorkspaceEvent {
  const nowhere = { x: 0, y: 0 }
  switch (event.type) {
    case 'objectsMoved':
      return Array.isArray(event.moves) ? { ...event, moves: event.moves.map((move) => ({ ...move, to: nowhere })) } : event
    case 'viewArranged':
      return { ...event, cards: event.cards.map((card) => ({ ...card, to: nowhere })) }
    case 'cardResized':
      return { ...event, to: nowhere }
    case 'objectEdited':
      return event.card ? { ...event, card: { ...event.card, to: nowhere } } : event
    case 'changesApplied':
      return { ...event, events: event.events.map(withoutPlaces) }
    default:
      return event
  }
}
