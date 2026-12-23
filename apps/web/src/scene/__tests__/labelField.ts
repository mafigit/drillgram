import type { Point, Workspace } from '@drillgram/model'
import type { Box } from '../picture'
import { workspaceOf } from './pictureCases'

// Views with a label on every line, for what is said of them far out (far.spec.ts), and for the
// core against it (packages/core js/__tests__/kept.spec.ts).

/** Numbers from 0 to `below`, the same for a seed. */
export function drawsOf(seed: number): (below: number) => number {
  let a = seed >>> 0
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}
export const CARD = { width: 220, height: 120 }
const WORDS = ['Reads', 'Sends orders to', 'Asks for the price of a thing', 'Pays', 'Gets tax amounts from', 'Says']
export interface LaidField {
  workspace: Workspace
  /** The cards and the lines by their ids. */
  cards: Map<string, Box>
  routes: Map<string, Point[]>
}
/** An Overview of so many cards in rows, with more room between some, and lines to the next in its row and column; `groups`: some rows are one. */
export function laidField(seed: number, across: number, down: number, { groups = false, view: more = {} }: { groups?: boolean; view?: object } = {}): LaidField {
  const draw = drawsOf(seed)
  const xs = Array.from({ length: across }, () => 60 + draw(9) * 60).map((_, i, gaps) => gaps.slice(0, i).reduce((sum, gap) => sum + gap + CARD.width, 0))
  const ys = Array.from({ length: down }, () => 90 + draw(6) * 50).map((_, i, gaps) => gaps.slice(0, i).reduce((sum, gap) => sum + gap + CARD.height, 0))
  const cards = new Map(ys.flatMap((y, row) => xs.map((x, column) => [`c${column}.${row}`, { x, y, ...CARD }] as const)))
  const objects = [...cards.keys()].map((id, i) => ({ id, kind: 'softwareSystem', name: `System ${id}`, ...(i % 7 === 0 && { external: true }) }))
  const parts = objects.filter((_, i) => i % 5 === 0).map(({ id }) => ({ id: `in ${id}`, kind: 'container', name: `Part of ${id}`, parent: id }))
  const routes = new Map<string, Point[]>()
  const connections: object[] = []
  const connect = (from: string, to: string, points: Point[]) => {
    const id = `${from} ${to}`
    routes.set(id, points)
    connections.push({ id, from, to, label: `${WORDS[draw(WORDS.length)]}${draw(2) ? ' [HTTPS/JSON]' : ''}` })
  }
  for (const [id, { x, y }] of cards) {
    const [column, row] = id.slice(1).split('.').map(Number) as [number, number]
    const [right, under] = [cards.get(`c${column + 1}.${row}`), cards.get(`c${column}.${row + 1}`)]
    const middle = y + CARD.height / 2
    if (right) connect(id, `c${column + 1}.${row}`, [{ x: x + CARD.width, y: middle }, { x: right.x, y: middle }])
    if (under) connect(id, `c${column}.${row + 1}`, [{ x: x + 60, y: y + CARD.height }, { x: x + 60, y: under.y }])
  }
  const workspace = workspaceOf([...objects, ...parts], connections, {
    view: { positions: Object.fromEntries([...cards].map(([id, { x, y }]) => [id, { x, y }])), sizes: Object.fromEntries([...cards.keys()].map((id) => [id, CARD])), ...(groups && { groups: ys.flatMap((_, row) => (row % 2 ? [] : [{ id: `g${row}`, name: `Zone ${row}`, type: 'VM', members: xs.map((_, column) => `c${column}.${row}`) }])) }), ...more },
  })
  return { workspace, cards, routes }
}
