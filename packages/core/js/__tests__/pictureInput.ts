// What a view is drawn with beside its workspace, for the pictures of the core against the
// reference's (picture.spec.ts, kept.spec.ts): routes, the icons it names.
import type { Scene } from '../../../../apps/web/src/scene/scene'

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
