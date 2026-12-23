// What a view is drawn with beside its workspace, for the pictures of the core against the
// reference's (picture.spec.ts, kept.spec.ts): draws of a case's own, routes, the icons it names.
import type { Scene } from '../../../../apps/web/src/scene/scene'

/** A stream of numbers in [0, 1) of this name's own: FNV-1a of it, then mulberry32. */
export function drawsOf(name: string): () => number {
  let a = 0x811c9dc5
  for (let i = 0; i < name.length; i++) a = Math.imul(a ^ name.charCodeAt(i), 0x01000193) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
export type RouteGiven = { route: Point[]; labelAt?: Point }

/** Every icon a view names: on its cards, on its frames' clouds, the workspace's own. */
export const iconsNamed = (scene: Scene): Set<string> =>
  new Set([...scene.cards.flatMap((card) => card.icons), ...(scene.groups ?? []).flatMap((group) => (group.style?.icon ? [group.style.icon] : [])), ...Object.keys(scene.customIcons ?? {})])

/** A route as the engine might lay it, round to the left of both boxes; stale ones moved off; some lines none (as display.spec.ts). */
export function routeOf(random: () => number, from: Box, to: Box): RouteGiven | undefined {
  const r = random()
  if (r >= 0.75) return undefined
  const [a, b] = [{ x: from.x, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  const left = Math.min(a.x, b.x) - 30
  const route = [a, { x: left, y: a.y }, { x: left, y: b.y }, b]
  const labelAt = { x: left - 20, y: (a.y + b.y) / 2 }
  if (r < 0.5) return { route, labelAt }
  if (r < 0.65) return { route: route.map((p) => ({ x: p.x + 500, y: p.y + 500 })), labelAt }
  return { route }
}
