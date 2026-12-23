import type { Point } from '@drillgram/model'
import type { LayoutEngine, Route, RouteRequest, Routes } from 'tidy-layout'
import type { Box } from './geometry'

const CLEARANCE = 4

/** The line of a frame, as four boxes without a width: a label lies on it, or not. */
export function frameEdges(frame: Box): Box[] {
  const { x, y, width, height } = frame
  return [
    { x, y, width, height: 0 },
    { x, y: y + height, width, height: 0 },
    { x, y, width: 0, height },
    { x: x + width, y, width: 0, height },
  ]
}

/**
 * The frames' lines the labels keep off: each frame once, however many connections run past it.
 * Written out for each connection they were 12 MB at 1,000 cards in 53 frames, and handing them to
 * the worker held the page for seconds at 5,000.
 */
export interface FrameLines {
  frames: readonly Box[]
  /** Per connection, the frames (their index) that hold both its ends: its label may lie across their lines. */
  holding: readonly (readonly number[])[]
}

/** What the label of a connection (its index) keeps off: the lines of the frames that do not hold both its ends. */
export function framesOff({ frames, holding }: FrameLines, connection: number): Box[] {
  const inside = holding[connection] ?? []
  return frames.flatMap((frame, i) => (inside.includes(i) ? [] : frameEdges(frame)))
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** A place for a label beside its line: the corner of its box, and how far its box lies from the line. */
export interface LabelPlace {
  corner: Point
  gap: number
}

/**
 * The places for a label beside one piece of its line after another, the closest first, each
 * on the side with the closest space: over the middle of the piece or, where the piece is longer
 * than the label, at either end of it (beside a card, between it and a frame's line). The middle
 * wins a tie. `over`: the label may lie on its own line (its own line is then no obstacle).
 * `clearance`: the room kept round the label, px of the diagram.
 */
export function clearPlaces(route: readonly Point[], size: Pick<Box, 'width' | 'height'>, obstacles: readonly Box[], over = false, clearance = CLEARANCE): LabelPlace[] {
  const places: LabelPlace[] = []
  for (let i = 1; i < route.length; i++) {
    const from = route[i - 1]!
    const to = route[i]!
    const upright = from.x === to.x
    const along = upright ? 'y' : 'x'
    const across = upright ? 'x' : 'y'
    const length = upright ? 'height' : 'width'
    const depth = upright ? 'width' : 'height'
    const [low, high] = [Math.min(from[along], to[along]), Math.max(from[along], to[along])]
    const middle = (low + high - size[length]) / 2
    // Off the ends far enough that a card the piece starts or ends at is not in the way.
    const room = high - low - size[length] - 4 * clearance
    const starts = room > 0 ? [middle, low + 2 * clearance, high - 2 * clearance - size[length]] : [middle]
    const line = from[across]
    const half = size[depth] / 2
    for (const start of starts) {
      const blocking = obstacles.filter((box) =>
        box[along] - clearance < start + size[length] && box[along] + box[length] + clearance > start,
      )
      for (const direction of [-1, 1]) {
        // Each interval is a range of distances from the line where the label would hit a box.
        const blocked = blocking
          .map((box) => {
            const near = direction * (box[across] - line)
            const far = direction * (box[across] + box[depth] - line)
            return [Math.min(near, far) - half - clearance, Math.max(near, far) + half + clearance] as const
          })
          .sort((a, b) => a[0] - b[0])
        let distance = over ? 0 : half + clearance
        for (const [near, far] of blocked) {
          if (distance <= near) break
          distance = Math.max(distance, far)
        }
        const side = line + direction * distance - half
        places.push({ corner: upright ? { x: side, y: start } : { x: start, y: side }, gap: Math.max(0, distance - half) })
      }
    }
  }
  // Closest first; of two as close, the one found first (`sort` keeps their order).
  return places.sort((a, b) => a.gap - b.gap)
}

/** Put a covered label beside one piece of its line, at the closest of its places. */
function clearCorner(route: Route, size: Pick<Box, 'width' | 'height'>, obstacles: Box[]): Point | null {
  return clearPlaces(route, size, obstacles)[0]?.corner ?? null
}

/**
 * Keep any label that the router had to put on a card readable at the given card positions.
 * `keepOff`: what else the label of a connection (by its index) may not lie on, though lines
 * cross it: the line of a frame that the connection runs into or out of (J42), so that its
 * label stands inside the frame or outside it, not across.
 */
export function routeWithClearLabels(
  engine: LayoutEngine,
  request: RouteRequest,
  keepOff: (connection: number) => readonly Box[] = () => [],
): Routes {
  const answer = engine.route(request)
  const labels = answer.labels.map((corner, i) => {
    const size = request.connections[i]?.label
    return corner && size ? { ...corner, ...size } : null
  })
  const covered = labels.flatMap((box, i) =>
    box && [...request.cards, ...keepOff(i)].some((card) => overlaps(box, card)) ? [i] : [],
  )
  if (covered.length === 0) return answer

  const lines = answer.routes.flatMap((route) =>
    route.slice(1).map((to, i) => {
      const from = route[i]!
      return {
        x: Math.min(from.x, to.x),
        y: Math.min(from.y, to.y),
        width: Math.abs(from.x - to.x),
        height: Math.abs(from.y - to.y),
      }
    }),
  )
  for (const i of covered) {
    const box = labels[i]!
    const otherLabels = labels.flatMap((label, j) => label && j !== i ? [label] : [])
    const obstacles = [...request.cards, ...lines, ...otherLabels, ...keepOff(i)]
    const corner = clearCorner(answer.routes[i]!, box, obstacles)
    if (!corner) continue
    answer.labels[i] = corner
    labels[i] = { ...box, ...corner }
  }
  return answer
}
