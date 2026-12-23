import { ROOT_VIEW_ID, validateWorkspace } from '../workspace'
import type { Point, ViewGroup, Workspace } from '../workspace'

/** From one block of cards to the next, right and down. */
const [ACROSS, DOWN] = [1200, 700]

/**
 * Blocks of five boxes: four in a frame, two of them in a frame of their own inside it, all in one
 * more that has no card itself, and one right of the frames in none. On the view of no box, or on the
 * one inside a box, its people around, or with a boundary around that box which holds a neighbour (J96).
 */
export function blocks(count: number, on: 'the Overview' | 'a box' | 'a box in a boundary' = 'the Overview'): Workspace {
  const inside = on !== 'the Overview'
  const bounded = on === 'a box in a boundary'
  const across = Math.ceil(Math.sqrt(count))
  const place = (block: number): Point => ({ x: (block % across) * ACROSS, y: Math.floor(block / across) * DOWN })
  const all = Array.from({ length: count }, (_, block) => block)
  const cards = all.flatMap((block) => {
    const { x, y } = place(block)
    return [[x, y], [x + 260, y], [x, y + 260], [x + 260, y + 260], [x + 640, y]].map(([left, top], i) => ({ id: `b${block}x${i}`, at: { x: left!, y: top! } }))
  })
  const groups: ViewGroup[] = all.flatMap((block) => [
    { id: `in${block}`, name: `In ${block}`, parent: `out${block}`, members: [`b${block}x0`, `b${block}x1`] },
    { id: `all${block}`, name: `All ${block}`, members: [] },
    { id: `out${block}`, name: `Out ${block}`, parent: `all${block}`, members: [`b${block}x2`, `b${block}x3`] },
  ])
  const positions = Object.fromEntries(cards.map(({ id, at }) => [id, at]))
  const boxes = cards.map(({ id }) => ({ id, name: id, kind: bounded ? ('component' as const) : inside ? ('container' as const) : ('softwareSystem' as const), ...(inside && { parent: 'Box' }) }))
  const ws: Workspace = inside
    ? {
        model: { objects: [...(bounded ? [{ id: 'System', kind: 'softwareSystem' as const, name: 'System' }, { id: 'Beside', kind: 'container' as const, name: 'Beside', parent: 'System' }] : []), { id: 'Box', kind: bounded ? 'container' : 'softwareSystem', name: 'Box', ...(bounded && { parent: 'System' }) }, { id: 'Rider', kind: 'person', name: 'Rider' }, ...boxes], connections: [] },
        views: [
          { id: ROOT_VIEW_ID, positions: { [bounded ? 'System' : 'Box']: { x: 0, y: 0 }, Rider: { x: 400, y: 0 } }, connections: [] },
          { id: 'inside-Box', scope: 'Box', positions: { ...positions, Rider: { x: 0, y: -600 }, ...(bounded && { Beside: { x: 0, y: -260 } }) }, connections: [], groups },
        ],
      }
    : { model: { objects: boxes, connections: [] }, views: [{ id: ROOT_VIEW_ID, positions, connections: [], groups }] }
  validateWorkspace(ws)
  return ws
}
