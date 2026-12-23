// Views with many frames of groups (J79, #119), drawn by seed: frames in frames, frames that run
// over each other and over cards of none, on a view of no box and on one inside a box, with people
// around its frame, a boundary around that, sticky notes loose, in frames and stuck on cards, and
// boxes the view does not show. Written whole, as saved work is, then changed by events of which
// many make a frame come over a card: what such a frame moves out of it, and where to, is what
// workspace.ts (`clearedFrames`) and frames.rs (`cleared_frames`) have to agree on.
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { ArrangedCard, ModelObject, Point, Size, View, ViewGroup, Workspace, WorkspaceEvent } from '@drillgram/model'

type Random = () => number
const below = (random: Random, count: number) => Math.floor(random() * count)
const pick = <T>(random: Random, list: readonly T[]): T => list[below(random, list.length)]!
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index))

/** Whole numbers for the most part, as the editor's grid gives them, and now and then a part of one, as an import does. */
const near = (random: Random, value: number, by: number) => value + (random() < 0.8 ? 10 * Math.round(((random() - 0.5) * by) / 10) : (random() - 0.5) * by)
const sizeOf = (random: Random): Size => ({ width: 150 + 10 * below(random, 20), height: 60 + 10 * below(random, 12) })

export interface GroupWorld {
  workspace: Workspace
  /** The view the frames are on. */
  view: string
}

/** A workspace with one view full of frames. */
export function groupWorld(random: Random): GroupWorld {
  const inside = random() < 0.45
  const count = 8 + below(random, 40)
  const columns = 3 + below(random, 6)
  // How far a card stands off its place on the grid: none on some, over each other on others.
  const loose = pick(random, [0, 60, 200, 700])
  const [wide, high] = [pick(random, [180, 260, 340]), pick(random, [100, 140, 220])]
  const objects: ModelObject[] = []
  if (inside) objects.push({ id: 'Sys', kind: 'softwareSystem', name: 'Sys' }, { id: 'Box', kind: 'container', name: 'Box', parent: 'Sys' })
  const kinds = inside ? ['component', 'component', 'component', 'component', 'person', 'container', 'softwareSystem'] as const : ['softwareSystem', 'person', 'box', 'softwareSystem'] as const
  const ids = times(count, (i) => {
    const kind = pick(random, kinds)
    const parent = kind === 'component' ? 'Box' : kind === 'container' ? 'Sys' : undefined
    const note = kind !== 'component' && kind !== 'container' ? random() < 0.12 : random() < 0.05
    objects.push({ id: `b${i}`, kind: note ? 'box' : kind, name: `B${i}`, ...(note ? { shape: 'stickyNote' as const } : {}), ...(parent && { parent }) } as ModelObject)
    return `b${i}`
  })
  const isNote = (id: string) => objects.find((object) => object.id === id)!.shape === 'stickyNote'
  const placed = ids.filter(() => random() > 0.12)
  const positions: Record<string, Point> = {}
  placed.forEach((id, i) => (positions[id] = { x: near(random, (i % columns) * wide, loose), y: near(random, Math.floor(i / columns) * high, loose) }))
  const sizes = Object.fromEntries(placed.filter(() => random() < 0.3).map((id) => [id, sizeOf(random)]))
  const attached = Object.fromEntries(
    placed.filter((id) => isNote(id) && random() < 0.6).flatMap((id) => {
      const on = placed.filter((other) => !isNote(other))
      return on.length > 0 ? [[id, pick(random, on)]] : []
    }),
  )
  // On the view inside a box only what the box holds stands in a frame.
  const grouped = placed.filter((id) => !inside || objects.find((object) => object.id === id)!.parent === 'Box')
  const groups: ViewGroup[] = []
  const free = new Set(grouped)
  const frames = 1 + below(random, 12)
  for (let g = 0; g < frames && free.size > 0; g++) {
    const list = [...free]
    // Cards beside each other for the most part, else any: such a frame runs over others.
    const from = below(random, list.length)
    const members = random() < 0.7 ? list.slice(from, from + 1 + below(random, 5)) : list.filter(() => random() < 3 / list.length)
    if (members.length === 0) continue
    members.forEach((id) => free.delete(id))
    const parent = groups.length > 0 && random() < 0.4 ? pick(random, groups).id : undefined
    groups.push({ id: `g${groups.length + 1}`, name: `G${groups.length + 1}`, ...(parent && { parent }), members })
  }
  // An outer frame after the one in it, in some.
  if (random() < 0.3) groups.reverse()
  const id = inside ? 'inside-Box' : ROOT_VIEW_ID
  const view: View = {
    id,
    ...(inside && { scope: 'Box' }),
    ...(inside && random() < 0.3 && { enclosing: random() < 0.5 }),
    positions,
    connections: [],
    ...(Object.keys(sizes).length > 0 && { sizes }),
    ...(groups.length > 0 && { groups }),
    ...(Object.keys(attached).length > 0 && { attached }),
  }
  const views = inside ? [{ id: ROOT_VIEW_ID, positions: { Sys: { x: 40, y: 40 } }, connections: [] }, { id: 'inside-Sys', scope: 'Sys', positions: { Box: { x: 40, y: 40 } }, connections: [] }, view] : [view]
  return { workspace: { model: { objects, connections: [] }, views }, view: id }
}

/** Many of its cards put in rows, as the layout engine does, clear of each other; the frames of those that stay come over them. */
function arranged(random: Random, view: View): ArrangedCard[] {
  const [x, y, columns] = [near(random, 300, 3000), near(random, 200, 2000), 2 + below(random, 5)]
  const cards = Object.keys(view.positions).filter(() => random() < 0.5)
  return cards.map((object, i) => ({ object, to: { x: x + (i % columns) * 420, y: y + Math.floor(i / columns) * 240 }, size: sizeOf(random) }))
}

/** One change of the view as it is now, or of what it shows. */
export function groupChange(random: Random, workspace: Workspace, viewId: string): WorkspaceEvent {
  const view = workspace.views.find((one) => one.id === viewId)!
  const cards = Object.keys(view.positions)
  const inside = view.scope !== undefined
  const groups = view.groups ?? []
  const some = (most: number) => [...new Set(times(1 + below(random, most), () => pick(random, cards)))]
  /** On or beside a card, where frames are. */
  const spot = (): Point => {
    const at = view.positions[pick(random, cards)]!
    return { x: near(random, at.x, 900), y: near(random, at.y, 700) }
  }
  const away = workspace.model.objects.filter((object) => !(object.id in view.positions) && object.id !== 'Sys' && object.id !== 'Box')
  const added = (): WorkspaceEvent => ({ type: 'objectAdded', view: viewId, kind: inside ? pick(random, ['component', 'component', 'person', 'softwareSystem']) : pick(random, ['softwareSystem', 'person', 'box']), name: `N${workspace.model.objects.length}`, ...(random() < 0.6 && { at: spot() }) })
  if (cards.length < 3) return added()
  const changes: [number, () => WorkspaceEvent][] = [
    [3, added],
    [away.length > 0 ? 3 : 0, () => ({ type: 'objectPlaced', view: viewId, object: pick(random, away).id, ...(random() < 0.7 && { at: spot() }) })],
    [8, () => ({ type: 'objectsMoved', view: viewId, moves: some(pick(random, [1, 1, 3, 8])).map((object) => ({ object, to: spot() })) })],
    [2, () => ({ type: 'objectsCopied', view: viewId, copies: some(3).map((object) => ({ object, ...(random() < 0.6 && { at: spot() }) })) })],
    [3, () => ({ type: 'cardResized', view: viewId, object: pick(random, cards), size: { width: 150 + 10 * below(random, 60), height: 60 + 10 * below(random, 50) }, ...(random() < 0.4 && { to: spot() }) })],
    [8, () => ({ type: 'cardsGrouped', view: viewId, objects: some(pick(random, [2, 4, 9])), name: groups.length > 0 && random() < 0.5 ? pick(random, groups).name : `F${below(random, 1000)}` })],
    [2, () => ({ type: 'cardsUngrouped', view: viewId, objects: some(3) })],
    [groups.length > 0 ? 4 : 0, () => { const group = pick(random, groups); return { type: 'groupEdited', view: viewId, group: group.id, name: group.name, what: '', parent: random() < 0.75 ? pick(random, groups).id : '' } as WorkspaceEvent }],
    [groups.length > 0 ? 1 : 0, () => ({ type: 'groupRemoved', view: viewId, group: pick(random, groups).id })],
    [2, () => ({ type: 'noteAttached', view: viewId, note: pick(random, workspace.model.objects.filter((object) => object.shape === 'stickyNote').concat(workspace.model.objects[0]!)).id, object: pick(random, cards), ...(random() < 0.5 && { to: spot() }) })],
    [1, () => ({ type: 'noteDetached', view: viewId, note: pick(random, Object.keys(view.attached ?? { none: '' })), ...(random() < 0.5 && { to: spot() }) })],
    [1, () => ({ type: 'cardsRemoved', view: viewId, objects: some(2) })],
    [1, () => ({ type: 'cardsLeftOff', view: viewId, objects: some(2) })],
    [1, () => ({ type: 'objectsRemoved', objects: some(1).filter((id) => id !== 'Box' && id !== 'Sys') })],
    [2, () => ({ type: 'viewArranged', view: viewId, cards: arranged(random, view) })],
    [inside ? 2 : 0, () => ({ type: 'viewEnclosingSet', view: viewId, shown: random() < 0.7 })],
    [inside ? 2 : 0, () => ({ type: 'objectMovedInto', object: pick(random, cards), into: pick(random, ['Box', 'Sys']) })],
  ]
  const all = changes.reduce((sum, [weight]) => sum + weight, 0)
  let left = random() * all
  for (const [weight, make] of changes) if ((left -= weight) < 0) return make()
  return added()
}
