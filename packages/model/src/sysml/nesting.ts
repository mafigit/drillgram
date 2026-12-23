import { objectById } from '../diagram/objectById'
import { CARD, cardSize, effectiveNotation, findViewInside, isStickyNote } from '../diagram/workspace'
import type { ModelObject, Size, View, Workspace } from '../diagram/workspace'
import { isPort, outsideNameBox, portNameOutside } from '../uml/component'
import { sysmlTitle } from './features'
import { ownOf, put } from '../own'

// A part drawn inside its owner's card on one view (SysML 4/10's gaps), as SysML's interconnection
// view draws a part's parts: where an interconnection view shows a box and a box inside it, however
// deep, the owner is a container around what of it the view shows. The box model nests a part on the
// view inside its owner; this puts it in its owner's card where a view shows both, which the general
// view never does (there a part beside its owner is a card of its own, its membership a line).
//
// Run after every change (`keptNestedParts`, events.ts), before the ports are stuck back on their
// boxes' borders, so a container's ports follow its border:
// - a part put on the view where its owner is goes into the owner's card, laid out as it is on the
//   view inside its owner, unless it stands in the card already (a saved layout);
// - a container moved takes what it holds along, but what an arrangement placed itself;
// - a container is as large as what it holds needs, with room for its title above, on one line.

/** The room between a container's border and what it holds, and above it, for its keyword and name. */
export const NESTED_PAD = 24
export const NESTED_HEAD = 56
const [PAD, HEAD] = [NESTED_PAD, NESTED_HEAD]
/** About how wide a character of a container's title is, at its 15 px semibold (main.css `.is-container .card-name`). */
export const NESTED_NAME_CHARACTER = 8.6
/** The room beside a container's title: the card's padding and border on both sides. */
const NAME_SIDES = 32
/** How wide a container is at least for its title on one line, above what it holds. */
export const nestedTitleWidth = (object: ModelObject | undefined) => (object === undefined ? 0 : Math.ceil(sysmlTitle(object.name, object.sysml).length * NESTED_NAME_CHARACTER) + NAME_SIDES)
/** The room a container leaves to a card it grew over and pushed below it: twice `CARD_GAP`. */
export const NESTED_GAP = 40
const GAP = NESTED_GAP

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const isPlaced = (view: View, id: string) => Object.hasOwn(view.positions, id)
/** The box round some boxes. */
const around = (boxes: readonly Box[]): Box => {
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
}
const boxOn = (view: View, id: string): Box => ({ ...view.positions[id]!, ...cardSize(view, id) })
const inside = (inner: Box, outer: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height

/**
 * Each card of an interconnection view that stands in another card of it (nesting by the box
 * model's ownership), by its id: the nearest box above it that the view shows. A port stands on its
 * box's border, not in it; a sticky note in nothing. Empty for a view of another notation.
 */
export function nestedCards(ws: Workspace, view: View): Map<string, string> {
  const nested = new Map<string, string>()
  // Most workspaces have no view in that notation: nothing is looked up for them.
  if (view.flow || view.interaction || !ws.views.some((one) => one.notation === 'sysmlInterconnection')) return nested
  const holds = (object: ModelObject | undefined) => object !== undefined && !isPort(object) && !isStickyNote(object) && object.id !== view.scope
  for (const id of Object.keys(view.positions)) {
    const object = objectById(ws, id)
    if (!holds(object)) continue
    for (let at = objectById(ws, object!.parent), steps = 0; at !== undefined && steps <= ws.model.objects.length; at = objectById(ws, at.parent), steps++) {
      if (at.id === view.scope) break
      if (isPlaced(view, at.id) && holds(at)) {
        nested.set(id, at.id)
        break
      }
    }
  }
  // Asked last, of the few views that have a card in another: it goes up through the views around.
  return nested.size > 0 && effectiveNotation(ws, view.id) !== 'sysmlInterconnection' ? new Map() : nested
}

/** Whether one of two cards stands in the other, however deep: they lie on each other by design. `nested` as `nestedCards` gives it. */
export function oneInOther(nested: ReadonlyMap<string, string>, a: string, b: string): boolean {
  const standsIn = (card: string, container: string) => {
    for (let at = nested.get(card), steps = 0; at !== undefined && steps <= nested.size; at = nested.get(at), steps++) if (at === container) return true
    return false
  }
  return standsIn(a, b) || standsIn(b, a)
}

/**
 * The interconnection views with their parts inside their owners' cards. The same workspace when
 * nothing changes. `arranged`: the cards an arrangement of a view placed, which stay where it put
 * them, also one whose place it kept while its container's corner went elsewhere.
 */
export function keptNestedParts(before: Workspace, after: Workspace, arranged?: { view: string; cards: ReadonlySet<string> }): Workspace {
  if (!after.views.some((view) => view.notation === 'sysmlInterconnection')) return after
  let changed = false
  const were = new Map(before.views.map((view) => [view.id, view]))
  const views = after.views.map((view) => {
    const kept = nestedView(after, view, were.get(view.id), arranged?.view === view.id ? arranged.cards : new Set())
    if (kept !== view) changed = true
    return kept
  })
  return changed ? { ...after, views } : after
}

function nestedView(ws: Workspace, view: View, was: View | undefined, placed: ReadonlySet<string>): View {
  const nested = nestedCards(ws, view)
  if (nested.size === 0) return view
  const positions = { ...view.positions }
  const sizes: Record<string, Size> = { ...view.sizes }
  const current = (): View => ({ ...view, positions, sizes })
  const containers = [...new Set(nested.values())]
  const holders = new Set(containers)
  /** All a container holds on the view, however deep, its ports and theirs too; its own ports with `ports`. */
  const held = (container: string, ports = false): string[] => {
    const all: string[] = []
    const walk = (owner: string) => {
      for (const id of Object.keys(positions)) {
        const object = objectById(ws, id)
        // By where it stands, not by its owner, which the view may not show.
        if (nested.get(id) !== owner && !(isPort(object) && object?.parent === owner && (owner !== container || ports))) continue
        all.push(id)
        walk(id)
      }
    }
    walk(container)
    return all
  }
  /** What a card takes on the view: its box, and a port's name where it stands outside its box (`outsideNameBox`). */
  const reach = (id: string): Box => {
    const box = boxOn(current(), id)
    const object = objectById(ws, id)
    if (object?.parent === undefined || !isPort(object) || !portNameOutside(object) || !isPlaced(view, object.parent)) return box
    return around([box, outsideNameBox(boxOn(current(), object.parent), box, sysmlTitle(object.name, object.sysml))])
  }
  /** What a card takes with all it holds and their ports, its own ports and their names too. */
  const reachAll = (id: string): Box => around([boxOn(current(), id), ...held(id, true).map(reach)])
  /** How deep a container stands: one held by none is 0. */
  const depth = (id: string): number => {
    let count = 0
    for (let at = nested.get(id); at !== undefined && count <= nested.size; at = nested.get(at)) count++
    return count
  }
  // A container moved takes along what it holds and did not move itself, nor was placed there by an
  // arrangement, a port with its box.
  const stays = (id: string) => placed.has(id) || placed.has(ownOf(view.attached, id) ?? '')
  if (was !== undefined) {
    for (const container of containers.sort((a, b) => depth(a) - depth(b))) {
      if (!isPlaced(was, container)) continue
      const [from, to] = [was.positions[container]!, view.positions[container]!]
      const [dx, dy] = [to.x - from.x, to.y - from.y]
      if (dx === 0 && dy === 0) continue
      for (const id of held(container)) {
        const before = ownOf(was.positions, id)
        if (stays(id) || before === undefined || before.x !== view.positions[id]!.x || before.y !== view.positions[id]!.y) continue
        positions[id] = { x: before.x + dx, y: before.y + dy }
      }
    }
  }
  // A part new on the view goes into its owner's card, laid out as on the view inside its owner, unless it stands in it already.
  const fresh = [...nested.keys()].filter((id) => was === undefined || !isPlaced(was, id)).sort((a, b) => depth(a) - depth(b))
  const settled = new Set([...nested.keys()].filter((id) => !fresh.includes(id)))
  for (const id of fresh) {
    const container = nested.get(id)!
    const outer = boxOn(current(), container)
    const from = positions[id]!
    if (!inside(boxOn(current(), id), outer)) {
      const owner = objectById(ws, id)!.parent
      const inner = owner === container ? findViewInside(ws, owner) : undefined
      const siblings = [...settled].filter((other) => nested.get(other) === container)
      // Where it stands from a part of its owner there already, as on the view inside its owner; the first one where the container's title ends.
      const anchor = inner !== undefined && isPlaced(inner, id) ? siblings.find((other) => isPlaced(inner, other)) : undefined
      if (inner !== undefined && isPlaced(inner, id) && anchor !== undefined) {
        positions[id] = { x: positions[anchor]!.x + inner.positions[id]!.x - inner.positions[anchor]!.x, y: positions[anchor]!.y + inner.positions[id]!.y - inner.positions[anchor]!.y }
      } else {
        // Below what the container holds already.
        const bottom = Math.max(outer.y + HEAD, ...siblings.map((other) => boxOn(current(), other).y + boxOn(current(), other).height + PAD))
        positions[id] = { x: outer.x + PAD, y: siblings.length === 0 ? outer.y + HEAD : bottom }
      }
      // What it holds comes with it, its ports too.
      const [dx, dy] = [positions[id]!.x - from.x, positions[id]!.y - from.y]
      for (const one of held(id, true)) positions[one] = { x: positions[one]!.x + dx, y: positions[one]!.y + dy }
      // The names of its ports on its left side stand in the container too: it goes right by them.
      const over = positions[id]!.x - reachAll(id).x
      if (over > 0) for (const one of [id, ...held(id, true)]) positions[one] = { x: positions[one]!.x + over, y: positions[one]!.y }
    }
    settled.add(id)
  }
  // Each container as large as what it holds needs, the deepest first.
  for (const container of containers.sort((a, b) => depth(b) - depth(a))) {
    const boxes = held(container).map(reach)
    if (boxes.length === 0) continue
    const left = Math.min(...boxes.map((one) => one.x)) - PAD
    const top = Math.min(...boxes.map((one) => one.y)) - HEAD
    const right = Math.max(...boxes.map((one) => one.x + one.width)) + PAD
    const bottom = Math.max(...boxes.map((one) => one.y + one.height)) + PAD
    positions[container] = { x: left, y: top }
    put(sizes, container, { width: Math.max(CARD.width, right - left, nestedTitleWidth(objectById(ws, container))), height: Math.max(CARD.height, bottom - top) })
  }
  // What a container grew over goes below it: each card or outermost container that overlaps
  // another goes under it, what it holds and its ports with it, until none overlaps (a few rounds).
  const blocks = () =>
    Object.keys(positions).filter((id) => !nested.has(id) && id !== view.scope && !isPort(objectById(ws, id)) && !isStickyNote(objectById(ws, id)) && ownOf(view.attached, id) === undefined)
  const near = (a: Box, b: Box) => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP
  for (let round = 0; round < 50 && containers.length > 0; round++) {
    const all = blocks().map((id) => ({ id, box: reachAll(id) }))
    const clash = all.flatMap((a) => all.filter((b) => a.id < b.id && near(a.box, b.box)).map((b) => [a, b] as const)).find(([a, b]) => holders.has(a.id) || holders.has(b.id))
    if (clash === undefined) break
    const [upper, lower] = clash[0].box.y <= clash[1].box.y ? clash : [clash[1], clash[0]]
    const dy = upper.box.y + upper.box.height + GAP - lower.box.y
    for (const id of [lower.id, ...held(lower.id, true)]) positions[id] = { x: positions[id]!.x, y: positions[id]!.y + dy }
  }
  const same = Object.keys(positions).every((id) => positions[id]!.x === view.positions[id]!.x && positions[id]!.y === view.positions[id]!.y) &&
    Object.keys(sizes).every((id) => ownOf(view.sizes, id)?.width === sizes[id]!.width && ownOf(view.sizes, id)?.height === sizes[id]!.height)
  return same ? view : { ...view, positions, sizes }
}

/**
 * The cards of a view nested with one (SysML 4/10's gaps): the containers it stands in and what it
 * holds, however deep. They lie over each other by design, so a card moved is in none of their ways.
 */
export function nestedWith(ws: Workspace, view: View, id: string): Set<string> {
  const nested = nestedCards(ws, view)
  const found = new Set<string>()
  if (nested.size === 0) return found
  for (let at = nested.get(id); at !== undefined && !found.has(at); at = nested.get(at)) found.add(at)
  for (const card of nested.keys()) {
    for (let at = nested.get(card), steps = 0; at !== undefined && steps <= nested.size; at = nested.get(at), steps++) {
      if (at === id) {
        found.add(card)
        break
      }
    }
  }
  return found
}
