import { nearestFillColour, nearestLineColour } from './model'
import type { BoxShape, Diagram, DiagramElement, DrawnBox, LineStyle, Relationship } from './model'
import type { Drawing, DrawnPath, DrawnText } from './drawing'
import type { Point } from './workspace'
import { boundsOfPoints, drawnColour, drawnRect, num, pathThrough } from './drawnParts'
import type { Rect } from './drawnParts'
import { leftOutCounted } from './importReport'
import type { TextRead } from './importReport'
import type { SvgDrawing, SvgPaint, SvgPart } from './svgDrawing'

// A Miro board exported as a vector PDF (Board, Export, "Export as image", "Vector PDF"), read
// back into boxes, as Confluence's whiteboards import one. The PDF is only a drawing, so this is
// a reading of shapes: a closed outline is a box (a sticky note, a shape, a frame), a box inside
// another stands in it, an open line between two boxes is a connection (towards its arrowhead),
// and a text belongs to the box it stands in, or to the line it runs along as its caption. Miro
// leaves the titles of frames out of the PDF: a frame is called "Frame". Found on exports of
// boards made for it (2026-11-26). Real exports (2026-12-18) are drawn by Chrome (Skia/PDF): a
// dashed line as a fill of its dashes, an arrowhead as an open V, a text item of its own joined by
// lines (a mind map, connectors) as a text a line or so from their ends, read so here.
//
// True to what it draws (J181, as an Excalidraw drawing): each box where the page has it and as
// large (`Diagram.layout`), a shape of ours with its fill as the nearest paper, a connection with
// its colour and dashes. What has no shape of ours comes in kept as drawn, its figures in its own
// colours: an outline none of ours matches, with its text; a line that joins no two boxes, with its
// arrowheads; a scribble on a plain box; a small figure in no box. What it cannot keep is counted
// in the report (`miroPdfRead`).

/** How a path is painted, as the PDF says: what a figure kept as drawn is drawn in. */
interface Paint {
  fill?: string
  stroke?: string
  lineWidth?: number
  dash?: number[]
}

const paintOf = (path: DrawnPath): Paint => ({
  ...(path.fill !== undefined && { fill: path.fill }),
  ...(path.stroke !== undefined && { stroke: path.stroke }),
  ...(path.lineWidth !== undefined && { lineWidth: path.lineWidth }),
  ...(path.dash !== undefined && { dash: path.dash }),
})

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

interface Region {
  box: Box
  points: Point[]
  /** Its pieces as drawn, for a region kept as drawn. */
  pieces: DrawnPath['pieces']
  curved: boolean
  fill?: string
  stroke?: string
  lineWidth?: number
  dash?: number[]
  parent?: Region
  texts: DrawnText[]
  /** Whether it is a band of another (the head of a container): not a box of its own. */
  band?: boolean
  /** What is drawn on it: the bars of a subroutine, the rim of a cylinder, the dot of a stop. */
  marks: Mark[]
}

interface Mark {
  points: Point[]
  closed: boolean
  filled: boolean
  paint: Paint
}

interface Line {
  points: Point[]
  path: DrawnPath
  /** The arrowheads at its ends. */
  heads: DrawnPath[]
  from?: Region
  to?: Region
  /** Its ends, at `from` and at `to`. */
  ends: [Point, Point]
  /** The texts of their own (their blocks, by number) it goes from and to, where no box is at that end. */
  fromText?: number
  toText?: number
  captions: DrawnText[]
  /** Whether it is a brace or a bracket beside a comment, a box of its own. */
  comment?: boolean
}

/** Figures drawn on their own, kept as drawn: a loose line, a scribble, a small figure. */
interface Loose {
  pieces: { points: Point[]; closed: boolean }[]
  paint: Paint
  /** More figures drawn with it: the heads of an arrow. */
  with: { pieces: { points: Point[]; closed: boolean }[]; paint: Paint }[]
  name: 'Line' | 'Arrow' | 'Drawing'
}

const boxOf = (points: Point[]): Box => ({
  left: Math.min(...points.map((p) => p.x)),
  top: Math.min(...points.map((p) => p.y)),
  right: Math.max(...points.map((p) => p.x)),
  bottom: Math.max(...points.map((p) => p.y)),
})
const widthOf = (b: Box) => b.right - b.left
const heightOf = (b: Box) => b.bottom - b.top
const areaOf = (b: Box) => widthOf(b) * heightOf(b)
const centre = (b: Box): Point => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 })
const holds = (outer: Box, inner: Box, slack: number) =>
  inner.left >= outer.left - slack && inner.right <= outer.right + slack && inner.top >= outer.top - slack && inner.bottom <= outer.bottom + slack
const holdsPoint = (b: Box, p: Point, slack = 0) => p.x >= b.left - slack && p.x <= b.right + slack && p.y >= b.top - slack && p.y <= b.bottom + slack
const textBox = (t: DrawnText): Box => ({ left: t.x, top: t.y, right: t.x + t.width, bottom: t.y + t.height })

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** How far a point is from a line through the points given, closed or not. */
function distanceToOutline(p: Point, points: Point[], closed: boolean): number {
  let best = Infinity
  const n = points.length
  for (let i = 0; i < (closed ? n : n - 1); i++) best = Math.min(best, distanceToSegment(p, points[i]!, points[(i + 1) % n]!))
  return n === 1 ? Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y) : best
}

const allPoints = (path: DrawnPath) => path.pieces.flatMap((piece) => piece.points)
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

type Corner = readonly [number, number]

/**
 * Outlines by their corners, in a box one wide and one high, going round. A drawing of them in
 * words, not anybody's paths: a star has ten corners, an arrow seven. Rounded corners are found
 * as one corner each, a little inside the box.
 */
const OUTLINES: [BoxShape | 'plain', Corner[]][] = [
  ['plain', [[0, 0], [1, 0], [1, 1], [0, 1]]],
  ['triangle', [[0.5, 0], [1, 1], [0, 1]]],
  ['flippedTriangle', [[0, 0], [1, 0], [0.5, 1]]],
  ['diamond', [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]],
  ['parallelogram', [[0.2, 0], [1, 0], [0.8, 1], [0, 1]]],
  ['leanLeft', [[0, 0], [0.8, 0], [1, 1], [0.2, 1]]],
  ['trapezoid', [[0.17, 0], [0.83, 0], [1, 1], [0, 1]]],
  ['invTrapezoid', [[0, 0], [1, 0], [0.83, 1], [0.17, 1]]],
  ['manualInput', [[0, 0.3], [1, 0], [1, 1], [0, 1]]],
  ['pentagon', [[0.5, 0], [1, 0.4], [0.8, 1], [0.2, 1], [0, 0.4]]],
  ['tag', [[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1]]],
  ['offPage', [[0, 0], [1, 0], [1, 0.65], [0.5, 1], [0, 0.65]]],
  ['odd', [[0, 0], [1, 0], [1, 1], [0, 1], [0.2, 0.5]]],
  ['card', [[0.1, 0], [1, 0], [1, 1], [0, 1], [0, 0.12]]],
  ['callout', [[0, 0], [1, 0], [1, 0.78], [0.37, 0.78], [0.22, 1], [0.22, 0.78], [0, 0.78]]],
  ['folder', [[0, 0], [0.38, 0], [0.38, 0.12], [1, 0.12], [1, 1], [0, 1]]],
  ['hexagon', [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]],
  ['step', [[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1], [0.2, 0.5]]],
  ['loopLimit', [[0.1, 0], [0.9, 0], [1, 0.2], [1, 1], [0, 1], [0, 0.2]]],
  ['hourglass', [[0, 0], [1, 0], [0.5, 0.5], [1, 1], [0, 1], [0.5, 0.5]]],
  ['bolt', [[0.83, 0], [0.4, 0.45], [1, 0.45], [0.17, 1], [0.6, 0.55], [0, 0.55]]],
  ['arrowRight', [[0, 0.2], [0.68, 0.2], [0.68, 0], [1, 0.5], [0.68, 1], [0.68, 0.8], [0, 0.8]]],
  ['arrowLeft', [[0, 0.5], [0.32, 0], [0.32, 0.2], [1, 0.2], [1, 0.8], [0.32, 0.8], [0.32, 1]]],
  ['octagon', [[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3]]],
  ['arrowBoth', [[0, 0.5], [0.32, 0], [0.32, 0.2], [0.68, 0.2], [0.68, 0], [1, 0.5], [0.68, 1], [0.68, 0.8], [0.32, 0.8], [0.32, 1]]],
  ['star', [[0.5, 0], [0.65, 0.33], [1, 0.38], [0.75, 0.63], [0.8, 1], [0.5, 0.8], [0.2, 1], [0.25, 0.63], [0, 0.38], [0.35, 0.33]]],
  ['cross', [[0.25, 0], [0.75, 0], [0.75, 0.25], [1, 0.25], [1, 0.75], [0.75, 0.75], [0.75, 1], [0.25, 1], [0.25, 0.75], [0, 0.75], [0, 0.25], [0.25, 0.25]]],
]

/** The points of an outline in a box one wide and one high. */
function normalised(points: Point[], box: Box): Point[] {
  const [w, h] = [widthOf(box) || 1, heightOf(box) || 1]
  return points.map((p) => ({ x: (p.x - box.left) / w, y: (p.y - box.top) / h }))
}

/** The corners of a closed outline: where it turns, its straight runs and gentle bends left out. */
function cornersOf(points: Point[]): Point[] {
  // Douglas and Peucker: keep the point farthest from the line between two kept ones.
  const simplify = (run: Point[], tolerance: number): Point[] => {
    if (run.length < 3) return run
    const [a, b] = [run[0]!, run.at(-1)!]
    let [far, at] = [0, 0]
    for (let i = 1; i < run.length - 1; i++) {
      const d = distanceToSegment(run[i]!, a, b)
      if (d > far) [far, at] = [d, i]
    }
    return far <= tolerance ? [a, b] : [...simplify(run.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(run.slice(at), tolerance)]
  }
  const start = points.reduce((best, p, i) => (p.x + p.y < points[best]!.x + points[best]!.y ? i : best), 0)
  const round = [...points.slice(start), ...points.slice(0, start), points[start]!]
  let corners = simplify(round, 0.03).slice(0, -1)
  // Two corners close together are the ends of one rounded corner.
  const merged: Point[] = []
  for (const c of corners) {
    const last = merged.at(-1)
    if (last && Math.hypot(c.x - last.x, c.y - last.y) < 0.115) merged[merged.length - 1] = { x: (c.x + last.x) / 2, y: (c.y + last.y) / 2 }
    else merged.push(c)
  }
  if (merged.length > 2 && Math.hypot(merged[0]!.x - merged.at(-1)!.x, merged[0]!.y - merged.at(-1)!.y) < 0.115) merged.pop()
  // A corner where the outline hardly turns is none.
  corners = merged
  for (let changed = true; changed && corners.length > 3; ) {
    changed = false
    for (let i = 0; i < corners.length && corners.length > 3; i++) {
      const [a, b, c] = [corners[(i + corners.length - 1) % corners.length]!, corners[i]!, corners[(i + 1) % corners.length]!]
      const turn = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x))
      if (Math.min(turn, 2 * Math.PI - turn) < 0.35) {
        corners.splice(i, 1)
        changed = true
      }
    }
  }
  return corners
}

/**
 * How far the corners found are from those of an outline, at the worst corner, in the best
 * order (either direction, from any corner); infinite for another number of corners.
 */
function distanceTo(found: Point[], outline: Corner[]): number {
  if (found.length !== outline.length) return Infinity
  const n = outline.length
  let best = Infinity
  for (const way of [1, -1]) {
    for (let shift = 0; shift < n; shift++) {
      const worst = Math.max(...outline.map(([x, y], i) => {
        const f = found[(shift + way * i + 2 * n) % n]!
        return Math.hypot(f.x - x, f.y - y)
      }))
      best = Math.min(best, worst)
    }
  }
  return best
}

/** The outline whose corners are nearest to those found, if one is near enough. */
function nearestOutline(found: Point[]): BoxShape | 'plain' | undefined {
  let best: [BoxShape | 'plain' | undefined, number] = [undefined, 0.16]
  for (const [shape, corners] of OUTLINES) {
    const d = distanceTo(found, corners)
    if (d < best[1]) best = [shape, d]
  }
  return best[0]
}

/**
 * Whether an outline is a rectangle round at its corners (`plain`), and round all along its short
 * ends (`stadium`): every point on the outline of its box with corners round by one radius.
 */
function roundedOf(outline: Point[], box: Box): 'plain' | 'stadium' | undefined {
  const [w, h] = [widthOf(box), heightOf(box)]
  const short = Math.min(w, h)
  if (short <= 0 || outline.length < 8) return undefined
  // The points and the middles of the runs between them: a corner cut off is no round one.
  const points = outline.flatMap((p, i) => {
    const q = outline[(i + 1) % outline.length]!
    return [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }]
  })
  /** How far a point is from the outline of the box with corners round by `r`. */
  const off = (p: Point, r: number) => {
    const cx = Math.min(Math.max(p.x, box.left + r), box.right - r)
    const cy = Math.min(Math.max(p.y, box.top + r), box.bottom - r)
    const d = Math.hypot(p.x - cx, p.y - cy)
    return d > 0 ? Math.abs(d - r) : Math.min(p.x - box.left, box.right - p.x, p.y - box.top, box.bottom - p.y)
  }
  let best = { worst: Infinity, r: 0 }
  for (let i = 0; i <= 20; i++) {
    const r = (short / 2) * (i / 20)
    const worst = points.reduce((most, p) => Math.max(most, off(p, r)), 0)
    if (worst < best.worst) best = { worst, r }
  }
  if (best.worst > short * 0.03) return undefined
  return best.r >= short * 0.45 && Math.abs(w - h) > short * 0.1 ? 'stadium' : 'plain'
}

/** How many bumps an outline has: the times its distance from the middle peaks. */
function bumps(outline: Point[]): number {
  const reach = outline.map((p) => Math.hypot(p.x - 0.5, p.y - 0.5))
  let count = 0
  const n = reach.length
  const span = Math.max(2, Math.round(n / 60))
  const window = (i: number, k: number) => Array.from({ length: 2 * k + 1 }, (_, j) => reach[(i - k + j + n) % n]!)
  for (let i = 0; i < n; i++) {
    // The highest point around, and higher by enough than the valleys a little further off.
    if (reach[i] === Math.max(...window(i, span)) && reach[i]! - Math.min(...window(i, 3 * span)) > 0.015) count++
  }
  return count
}

/** Whether the points lie along one straight line. */
const straight = (points: Point[]) => points.every((p) => distanceToSegment(p, points[0]!, points.at(-1)!) < 0.04)

const near = (points: Point[], x: number, y: number, by = 0.08) => points.some((p) => Math.hypot(p.x - x, p.y - y) < by)

/** How dark a colour is, from 0 (white) to 1 (black). */
function darkness(hex: string | undefined): number {
  const found = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '')
  if (!found) return 0
  return 1 - (0.3 * parseInt(found[1]!, 16) + 0.59 * parseInt(found[2]!, 16) + 0.11 * parseInt(found[3]!, 16)) / 255
}

/**
 * The outline a region has, where it is one of ours, from its corners and what is drawn on it:
 * `plain` a box (a rectangle, round at its corners or not), `none` an outline none of ours matches.
 */
function outlineOf(region: Region): BoxShape | 'plain' | 'none' {
  const { box } = region
  if (widthOf(box) <= 0 || heightOf(box) <= 0) return 'none'
  const outline = normalised(region.points, box)
  const marks = region.marks.map((mark) => ({ ...mark, points: normalised(mark.points, box) }))
  const lines = marks.filter((mark) => !mark.closed).map((mark) => ({ ...mark, box: boxOf(mark.points) }))
  const across = (m: { box: Box }) => widthOf(m.box) > 0.8
  const upright = (m: { box: Box }) => heightOf(m.box) > 0.8

  const reach = outline.map((p) => Math.hypot(p.x - 0.5, p.y - 0.5) * 2)
  if (outline.length >= 12 && Math.min(...reach) > 0.93 && Math.max(...reach) < 1.07) {
    if (region.fill && !region.stroke && darkness(region.fill) > 0.5) return 'filledCircle'
    if (marks.some((m) => m.closed)) return 'doubleCircle'
    const flat = lines.filter((m) => heightOf(m.box) < 0.1)
    const tall = lines.filter((m) => widthOf(m.box) < 0.1)
    if (flat.some((m) => m.box.top > 0.9)) return 'magneticTape'
    // A plus or a cross goes from side to side.
    if (flat.some((m) => widthOf(m.box) > 0.6) && tall.some((m) => heightOf(m.box) > 0.6)) return 'circlePlus'
    if (lines.some((m) => widthOf(m.box) > 0.5 && heightOf(m.box) > 0.5)) return 'circleCross'
    return 'circle'
  }
  // What is drawn on it: a rim (curved, across the top), bars and heads (straight), the pages
  // of a pile behind it (bent once).
  const rims = lines.filter((m) => !straight(m.points) && across(m) && heightOf(m.box) < 0.3 && m.box.bottom < 0.4)
  const pages = lines.filter((m) => !straight(m.points) && widthOf(m.box) > 0.4 && heightOf(m.box) > 0.4)
  const bars = lines.filter((m) => straight(m.points) && upright(m))
  const heads = lines.filter((m) => straight(m.points) && across(m))
  if (rims.length > 0) {
    if (rims.length > 1) return 'disk'
    return near(outline, 0, 1, 0.1) ? 'cylinder' : 'bucket'
  }
  if (lines.some((m) => !straight(m.points) && upright(m) && m.box.left > 0.7)) return 'queue'

  // A rectangle round at its corners, however round: a box; round all along its ends, a pill.
  const rounded = region.curved ? roundedOf(region.points, box) : undefined
  if (rounded === 'stadium' && region.marks.length === 0) return 'stadium'
  const corners = cornersOf(outline)
  const found = rounded === 'plain' ? 'plain' : nearestOutline(corners)
  if (found !== undefined && found !== 'plain') return found

  // A box with a narrow tail below it: a callout.
  const tail = outline.filter((p) => p.y > 0.9).map((p) => p.x)
  if (near(corners, 0, 0, 0.1) && near(corners, 1, 0, 0.1) && tail.length > 0 && Math.max(...tail) - Math.min(...tail) < 0.3 && Math.min(...tail) > 0.05 && Math.max(...tail) < 0.95 && !near(outline, 0, 1, 0.1) && !near(outline, 1, 1, 0.1)) {
    const body = outline.filter((p) => p.y < 0.7)
    if (body.length > 0 && Math.min(...body.map((p) => p.x)) < 0.03 && Math.max(...body.map((p) => p.x)) > 0.97) return 'callout'
  }
  // A wavy lower edge under a straight top: a document.
  const lowest = (x: number) => {
    let y = -Infinity
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]!
      if ((a.x - x) * (b.x - x) <= 0 && a.x !== b.x) y = Math.max(y, a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y))
    })
    return y
  }
  if (near(outline, 0, 0, 0.1) && near(outline, 1, 0, 0.1) && Math.abs(lowest(0.25) - lowest(0.75)) > 0.08) {
    if (pages.length > 0) return 'documents'
    if (bars.length > 0) return 'linedDocument'
    if (lines.length > 0) return 'taggedDocument'
    return 'document'
  }
  if (pages.length > 0) return 'processes'

  const corner = (x: number, y: number) => near(outline, x, y, 0.06)
  const [tl, tr, br, bl] = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
  if (found === 'plain' || (!region.curved && corners.length === 4)) {
    // A box: what is drawn on it says which.
    const left = bars.filter((m) => m.box.left < 0.3)
    const right = bars.filter((m) => m.box.right > 0.7)
    if (left.length > 0 && right.length > 0) return 'subroutine'
    if (left.length > 0 && heads.some((m) => m.box.top < 0.3)) return 'internalStorage'
    if (left.length > 0) return 'linedProcess'
    if (heads.some((m) => m.box.top < 0.4)) return 'divided'
    if (marks.some((m) => m.closed && boxOf(m.points).left > 0.6 && boxOf(m.points).top > 0.6)) return 'taggedProcess'
  }
  // An oval with a tail below: a speech bubble.
  const sides = outline.filter((p) => p.x < 0.03 || p.x > 0.97)
  const oval = sides.length > 0 ? (2 * sides.reduce((sum, p) => sum + p.y, 0)) / sides.length : 1
  if (oval < 0.95 && outline.some((p) => p.y > oval + 0.05)) {
    const body = outline.filter((p) => p.y < oval * 0.85)
    const off = body.map((p) => Math.hypot((p.x - 0.5) / 0.5, (p.y - oval / 2) / (oval / 2)))
    if (body.length >= 8 && Math.min(...off) > 0.9 && Math.max(...off) < 1.1) return 'speechBubble'
  }

  // Bumps all round: a cloud, or with many sharp ones a bang.
  const count = bumps(outline)
  if (region.curved && Math.min(...reach) > 0.5 && count >= 5 && corners.length >= 8) return count >= 14 ? 'bang' : 'cloud'

  // Bent at both sides: stored data; round where a box has corners: a pill, a delay, a display.
  if (region.curved) {
    if (tr && br && !tl && !bl && near(outline, 0, 0.5, 0.05) && outline.some((p) => Math.abs(p.y - 0.5) < 0.1 && p.x > 0.8 && p.x < 0.97)) return 'storedData'
    if (found === undefined) {
      const flatTop = outline.filter((p) => p.y < 0.02).map((p) => p.x)
      const flat = flatTop.length > 0 ? Math.max(...flatTop) - Math.min(...flatTop) : 0
      if (!tl && !tr && !br && !bl && flat > 0.3 && Math.min(...flatTop) > 0.15 && Math.max(...flatTop) < 0.85 && near(outline, 0, 0.5) && near(outline, 1, 0.5)) return 'stadium'
      if (tl && bl && !tr && !br && near(outline, 1, 0.5)) return 'delay'
      if (!tl && !bl && !tr && !br && near(outline, 0, 0.5, 0.05) && outline.some((p) => Math.abs(p.y - 0.5) < 0.1 && p.x > 0.97)) return 'display'
    }
  }
  if (found === 'plain') return 'plain'

  // Four corners, two on the top edge and two on the bottom: slanted or narrowing.
  const top = corners.filter((c) => c.y < 0.1).map((c) => c.x)
  const bottom = corners.filter((c) => c.y > 0.9).map((c) => c.x)
  if (corners.length === 4 && top.length === 2 && bottom.length === 2) {
    const [t, b] = [Math.abs(top[0]! - top[1]!), Math.abs(bottom[0]! - bottom[1]!)]
    if (Math.abs(t - b) < 0.15) return Math.min(...top) > Math.min(...bottom) ? 'parallelogram' : 'leanLeft'
    return t < b ? 'trapezoid' : 'invTrapezoid'
  }
  return 'none'
}

/** The lines of texts that stand together, top to bottom, each line left to right. */
function linesOf(texts: DrawnText[]): string[] {
  const sorted = [...texts].sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: DrawnText[][] = []
  for (const text of sorted) {
    const line = lines.at(-1)
    if (line && Math.abs(line[0]!.y - text.y) < Math.max(line[0]!.height, text.height) / 2) line.push(text)
    else lines.push([text])
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .reduce((said, text, i) => {
          const before = line[i - 1]
          const gap = before ? text.x - (before.x + before.width) : 0
          return said + (before && gap > text.height * 0.2 && !said.endsWith(' ') && !text.text.startsWith(' ') ? ' ' : '') + text.text
        }, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((line) => line !== '')
}

/** Texts outside every box that stand together, as Miro's text items are drawn: one block each. */
function blocksOf(texts: DrawnText[]): DrawnText[][] {
  const blocks: DrawnText[][] = []
  for (const text of [...texts].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const block = blocks.find((b) =>
      b.some((other) => text.y - (other.y + other.height) < other.height * 0.6 && text.y >= other.y - other.height / 2 && text.x < other.x + other.width + other.height && text.x + text.width > other.x - other.height),
    )
    if (block) block.push(text)
    else blocks.push([text])
  }
  return blocks
}

/**
 * Dashed or dotted, as a dash pattern of the PDF says: a dot where a dash is no longer than 1.5
 * line widths, by the line's own width (a board exported small draws lines far thinner than a
 * point); a line of no width given is drawn one point wide.
 */
function lineStyleOf(paint: Paint): LineStyle | undefined {
  const dash = paint.dash ?? []
  if (!dash.some((length) => length > 0)) return undefined
  const width = paint.lineWidth !== undefined && paint.lineWidth > 0 ? paint.lineWidth : 1
  return dash[0]! <= width * 1.5 ? 'dotted' : 'dashed'
}

/** How a figure kept as drawn is painted: in its own colours, black as the theme's text. */
function svgPaintOf(paint: Paint): SvgPaint {
  const [stroke, fill] = [drawnColour(paint.stroke), drawnColour(paint.fill)]
  const width = paint.lineWidth
  const dash = lineStyleOf(paint)
  return {
    ...(stroke !== undefined && { stroke }),
    ...(stroke !== undefined && width !== undefined && Number.isFinite(width) && width >= 0 && { strokeWidth: num(width) }),
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && dash !== undefined && { dash }),
  }
}

/** The path through pieces, from `origin`; closed where `closed` or the piece is. */
const piecesPath = (pieces: readonly { points: Point[]; closed: boolean }[], origin: Point, closed = false) =>
  pieces
    .filter((piece) => piece.points.length > 0)
    .map((piece) => pathThrough(piece.points, origin, closed || piece.closed))
    .join(' ')

/** A text of the page as a text of a card kept as drawn, from `origin`. */
const textPart = (text: DrawnText, origin: Point): SvgPart => ({
  type: 'text',
  x: num(text.x - origin.x),
  y: num(text.y - origin.y),
  text: text.text,
  size: Math.max(1, num(text.height)),
  width: Math.max(0, num(text.width)),
})

const rectOf = (b: Box): Rect => ({ x: b.left, y: b.top, width: widthOf(b), height: heightOf(b) })

/** What a page held that the import leaves out, counted. */
interface PageLeft {
  /** Lines that run nowhere: all their points at one place. */
  noLength: number
  /** Outlines of boxes that hold others that are no shape of ours: they come in as plain frames. */
  frameOutline: number
}

const farthest = (points: Point[], from: Point) => points.reduce((best, p) => (Math.hypot(p.x - from.x, p.y - from.y) > Math.hypot(best.x - from.x, best.y - from.y) ? p : best), points[0]!)

/**
 * A line drawn dashed as Chrome's PDF (Skia) draws it in Miro's export: a fill of its dashes, each
 * a small closed piece, one after the other along the line, as like each other as dashes are. Read
 * back as the line it is, stroked in the fill's colour, as wide as a dash and dashed as they are;
 * a ring of them round a shape as its outline. Any other path as it is.
 */
function dashesAsLine(path: DrawnPath): DrawnPath {
  const { pieces } = path
  if (path.fill === undefined || path.stroke !== undefined || pieces.length < 3 || !pieces.every((piece) => piece.closed && piece.points.length >= 3)) return path
  const centres = pieces.map((piece) => centre(boxOf(piece.points)))
  // Each dash measured along the line where it lies (from the dash before it to the one after) and across it.
  const dashes = pieces.map(({ points }, i) => {
    const [before, after] = [centres[Math.max(0, i - 1)]!, centres[Math.min(centres.length - 1, i + 1)]!]
    const way = Math.hypot(after.x - before.x, after.y - before.y) || 1
    const [ux, uy] = [(after.x - before.x) / way, (after.y - before.y) / way]
    const along = points.map((p) => p.x * ux + p.y * uy)
    const across = points.map((p) => p.y * ux - p.x * uy)
    return { points, length: Math.max(...along) - Math.min(...along), width: Math.max(...across) - Math.min(...across), at: centres[i]! }
  })
  const whole = boxOf(pieces.flatMap((piece) => piece.points))
  const span = Math.hypot(widthOf(whole), heightOf(whole))
  const dash = median(dashes.map((d) => d.length))
  const steps = dashes.slice(1).map((d, i) => Math.hypot(d.at.x - dashes[i]!.at.x, d.at.y - dashes[i]!.at.y))
  const step = median(steps)
  const alike = dashes.every((d) => d.length <= dash * 3 && d.length <= span * 0.2)
  const chained = step > 0 && step <= dash * 4 && steps.every((s) => s <= step * 2.5)
  if (!alike || !chained || dash <= 0) return path
  const [first, last] = [dashes[0]!, dashes.at(-1)!]
  const ring = pieces.length >= 8 && Math.hypot(first.at.x - last.at.x, first.at.y - last.at.y) <= step * 2.5
  const points = ring
    ? dashes.map((d) => d.at)
    : [farthest(first.points, dashes[1]!.at), ...dashes.map((d) => d.at), farthest(last.points, dashes.at(-2)!.at)]
  const lineWidth = median(dashes.map((d) => d.width))
  return { pieces: [{ points, closed: ring, curved: pieces.some((piece) => piece.curved) }], stroke: path.fill, lineWidth, dash: [dash, Math.max(0, step - dash)] }
}

/** The boxes and connections a page of a Miro board's vector PDF shows, where it shows them, and what it left out. */
function readPage(drawing: Drawing): { diagram: Diagram; left: PageLeft } {
  const left: PageLeft = { noLength: 0, frameOutline: 0 }
  const page = drawing.width * drawing.height
  // A path filled is a closed shape, as the PDF fills it: each piece closed. A fill of dashes is a line.
  const painted = drawing.paths.map(dashesAsLine).filter((path) => path.pieces.length > 0 && (path.fill || path.stroke))
  const closedPaths = painted.filter((path) => path.pieces.every((piece) => piece.closed) || !path.stroke)
  const openPaths = painted.filter((path) => !closedPaths.includes(path) && path.pieces.some((piece) => !piece.closed && piece.points.length > 1))
  // What is drawn behind everything: the board's ground.
  const shapes = closedPaths.filter((path) => areaOf(boxOf(allPoints(path))) < page * 0.9)
  const size = median(shapes.map((path) => Math.max(widthOf(boxOf(allPoints(path))), heightOf(boxOf(allPoints(path))))))
  /** How near counts as touching, for the scale the board was exported at. */
  const slack = Math.max(1, size * 0.04)
  const reach = Math.max(2, size * 0.15)

  const ends = openPaths.map((path) => [path.pieces[0]!.points[0]!, path.pieces.at(-1)!.points.at(-1)!] as const)
  const isArrowhead = (path: DrawnPath) => {
    const box = boxOf(allPoints(path))
    return Math.max(widthOf(box), heightOf(box)) < size * 0.35 && ends.some((pair) => pair.some((p) => holdsPoint(box, p, slack)))
  }
  // An arrowhead drawn open, a V stroked: small, at the end of a longer line.
  const spanOf = (path: DrawnPath) => {
    const box = boxOf(allPoints(path))
    return Math.max(widthOf(box), heightOf(box))
  }
  const openHeads = new Set(
    openPaths.filter((path) => {
      const box = boxOf(allPoints(path))
      const span = spanOf(path)
      return span > 0 && span < size * 0.35 && openPaths.some((other, i) => other !== path && spanOf(other) > span * 2 && ends[i]!.some((p) => holdsPoint(box, p, slack)))
    }),
  )
  const arrowheads = [...shapes.filter(isArrowhead), ...openHeads].map((path) => ({ box: boxOf(allPoints(path)), path }))

  // A shape is often drawn twice, filled and then its outline: one region.
  const regions: Region[] = []
  /** Closed paths too small to be boxes: marks on a box (a dot, a tag), if they stand in one. */
  const small: Mark[] = []
  for (const path of shapes) {
    if (isArrowhead(path)) continue
    const points = allPoints(path)
    const box = boxOf(points)
    if (Math.min(widthOf(box), heightOf(box)) < size * 0.2) {
      small.push({ points, closed: true, filled: path.fill !== undefined && path.stroke === undefined, paint: paintOf(path) })
      continue
    }
    // The fill and the outline of one shape have the same box; a ring just inside is another.
    const tight = Math.min(slack, Math.max(0.25, Math.min(widthOf(box), heightOf(box)) * 0.02))
    const same = regions.find((r) => Math.abs(r.box.left - box.left) < tight && Math.abs(r.box.top - box.top) < tight && Math.abs(r.box.right - box.right) < tight && Math.abs(r.box.bottom - box.bottom) < tight)
    if (same) {
      same.fill ??= path.fill
      same.stroke ??= path.stroke
      same.lineWidth ??= path.lineWidth
      same.dash ??= path.dash
      continue
    }
    regions.push({ box, points, pieces: path.pieces, curved: path.pieces.some((piece) => piece.curved), ...paintOf(path), texts: [], marks: [] })
  }
  // Inside: the smallest region around it. A band across the whole width at the top or the
  // bottom of its region (the head of a container) is part of that region.
  const bySize = [...regions].sort((a, b) => areaOf(a.box) - areaOf(b.box))
  for (const region of regions) {
    region.parent = bySize.find((other) => other !== region && areaOf(other.box) > areaOf(region.box) && holds(other.box, region.box, slack))
    const p = region.parent
    if (
      p &&
      heightOf(region.box) < heightOf(p.box) * 0.85 &&
      Math.abs(p.box.left - region.box.left) < slack &&
      Math.abs(p.box.right - region.box.right) < slack &&
      (Math.abs(p.box.top - region.box.top) < slack || Math.abs(p.box.bottom - region.box.bottom) < slack)
    ) {
      region.band = true
      p.fill ??= region.fill
    }
  }
  // A ring just inside a round box, or a dot in its middle, is part of it (a double circle).
  for (const region of regions) {
    const p = region.parent
    if (!p || region.band || !region.curved || !p.curved) continue
    const margins = [region.box.left - p.box.left, p.box.right - region.box.right, region.box.top - p.box.top, p.box.bottom - region.box.bottom]
    const [c, pc] = [centre(region.box), centre(p.box)]
    const concentric = Math.hypot(c.x - pc.x, c.y - pc.y) < Math.min(widthOf(p.box), heightOf(p.box)) * 0.1
    // A ring just inside it, or a dot in its middle (a stop).
    if (margins.every((m) => m < Math.min(widthOf(p.box), heightOf(p.box)) * 0.2) || (concentric && areaOf(region.box) < areaOf(p.box) * 0.3)) {
      region.band = true
      p.marks.push({ points: region.points, closed: true, filled: false, paint: { ...(region.fill !== undefined && { fill: region.fill }), ...(region.stroke !== undefined && { stroke: region.stroke }), ...(region.lineWidth !== undefined && { lineWidth: region.lineWidth }) } })
    }
  }
  const real = (region: Region | undefined): Region | undefined => (region?.band ? real(region.parent) : region)
  const boxes = regions.filter((region) => !region.band)
  for (const region of boxes) region.parent = real(region.parent)
  const smallestAround = (points: Point[]) => {
    const b = boxOf(points)
    return [...boxes].sort((x, y) => areaOf(x.box) - areaOf(y.box)).find((region) => holds(region.box, b, slack))
  }
  /** Figures drawn on their own, kept as drawn. */
  const loose: Loose[] = []
  for (const mark of small) {
    const on = smallestAround(mark.points)
    if (on) on.marks.push(mark)
    else loose.push({ pieces: [{ points: mark.points, closed: true }], paint: mark.paint, with: [], name: 'Drawing' })
  }
  const hasParts = (region: Region) => boxes.some((other) => other.parent === region)

  // Lines between two boxes. The end with an arrowhead is where it goes.
  const nearest = (p: Point) => {
    let found: Region | undefined
    let best = reach
    for (const region of boxes) {
      const d = distanceToOutline(p, region.points, true)
      if (d < best || (d === best && found && areaOf(region.box) < areaOf(found.box))) [found, best] = [region, d]
    }
    return found
  }
  const lines: Line[] = []
  for (const path of openPaths) {
    if (openHeads.has(path)) continue
    const points = allPoints(path)
    const bounds = boxOf(points)
    if (widthOf(bounds) === 0 && heightOf(bounds) === 0) {
      left.noLength++
      continue
    }
    let [start, end] = [points[0]!, points.at(-1)!]
    const arrowAt = (p: Point) => arrowheads.find((head) => holdsPoint(head.box, p, slack))
    const [atStart, atEnd] = [arrowAt(start), arrowAt(end)]
    // The tip of an arrowhead is the corner farthest from the line's other end.
    const tip = (box: Box, other: Point): Point =>
      [
        { x: box.left, y: box.top },
        { x: box.right, y: box.top },
        { x: box.left, y: box.bottom },
        { x: box.right, y: box.bottom },
        { x: (box.left + box.right) / 2, y: box.top },
        { x: (box.left + box.right) / 2, y: box.bottom },
        { x: box.left, y: (box.top + box.bottom) / 2 },
        { x: box.right, y: (box.top + box.bottom) / 2 },
      ].sort((a, b) => Math.hypot(b.x - other.x, b.y - other.y) - Math.hypot(a.x - other.x, a.y - other.y))[0]!
    if (atEnd) end = tip(atEnd.box, start)
    if (atStart) start = tip(atStart.box, end)
    let [from, to] = [nearest(start), nearest(end)]
    if (atStart && !atEnd) [from, to] = [to, from]
    // A line that joins no two boxes, inside one and reaching its outline, is drawn on it: a bar, a rim.
    const around = (!from || !to || from === to) && !atStart && !atEnd ? smallestAround(points) : undefined
    const on = around && [start, end].some((p) => distanceToOutline(p, around.points, true) <= slack) ? around : undefined
    if (on) for (const piece of path.pieces) on.marks.push({ points: piece.points, closed: piece.closed, filled: false, paint: paintOf(path) })
    else {
      const heads = [...new Set([atStart, atEnd])].flatMap((head) => (head ? [head.path] : []))
      lines.push({ points, path, heads, from, to, ends: atStart && !atEnd ? [end, start] : [start, end], captions: [] })
    }
  }

  // A tall line on its own is a brace or a bracket beside a comment: a box of its own, which
  // takes the room beside it, at its open side, for the words. Two braces facing each other are one.
  const comments: (Region & { shape: BoxShape; opens: 1 | -1 })[] = []
  for (const line of lines) {
    if (line.from && line.to && line.from !== line.to) continue
    const b = boxOf(line.points)
    if (heightOf(b) < 2 * widthOf(b) || heightOf(b) < size * 0.3) continue
    const at = normalised(line.points, b)
    // A brace or a bracket ends at its top and its bottom, on the side it opens to; a curve from
    // one side to the other (a branch of a mind map) is none.
    const [first, last] = [at[0]!, at.at(-1)!]
    if (Math.abs(first.x - last.x) > 0.5 || Math.min(first.y, last.y) > 0.15 || Math.max(first.y, last.y) < 0.85) continue
    const mean = (xs: number[]) => (xs.length > 0 ? xs.reduce((a, x) => a + x, 0) / xs.length : 0.5)
    // Where it is at its middle (a brace's point), and halfway up and down (its spine).
    const middle = at.filter((p) => Math.abs(p.y - 0.5) < 0.08).map((p) => p.x)
    const spine = mean(at.filter((p) => Math.abs(p.y - 0.25) < 0.08 || Math.abs(p.y - 0.75) < 0.08).map((p) => p.x))
    const curly = spine > 0.25 && spine < 0.75
    const shape: BoxShape = curly && Math.min(...middle, 1) < 0.15 ? 'brace' : curly && Math.max(...middle, 0) > 0.85 ? 'braceRight' : 'bracket'
    const opens = shape === 'braceRight' ? -1 : 1
    const box = opens === 1 ? { ...b, right: b.right + heightOf(b) } : { ...b, left: b.left - heightOf(b) }
    line.from = line.to = undefined
    line.comment = true
    comments.push({ box, points: [], pieces: [], curved: false, texts: [], marks: [], shape, opens })
  }
  for (const opening of comments.filter((c) => c.shape === 'brace')) {
    const right = comments.find((c) => c.shape === 'braceRight' && c.box.left > opening.box.left && Math.abs(c.box.top - opening.box.top) < slack * 3 && Math.abs(c.box.bottom - opening.box.bottom) < slack * 3)
    if (!right) continue
    comments.splice(comments.indexOf(right), 1)
    opening.box = { ...opening.box, right: right.box.right }
    opening.shape = 'braces'
  }
  for (const comment of comments) {
    const { left, top, right, bottom } = comment.box
    comment.points = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]
    boxes.push(comment)
  }
  const commentShape = new Map<Region, BoxShape>(comments.map((c) => [c, c.shape]))
  const textHolders = [...boxes].sort((a, b) => areaOf(a.box) - areaOf(b.box))
  const joins = (line: Line) => line.from !== undefined && line.to !== undefined && line.from !== line.to

  // Each text to the box it stands in; a text along a line is its caption; a text in no box
  // and on no line is a box of its own, as a text item of Miro.
  const lone: DrawnText[] = []
  for (const text of drawing.texts) {
    const mid = centre(textBox(text))
    const around = textHolders.find((region) => holdsPoint(region.box, mid))
    const line = lines.find((l) => joins(l) && distanceToOutline(mid, l.points, false) < text.height + slack)
    if (around && !hasParts(around)) around.texts.push(text)
    else if (line) line.captions.push(text)
    else if (around) around.texts.push(text)
    else lone.push(text)
  }

  // A line to a text of its own, as Miro joins its text items (a branch of a mind map, a
  // connector), goes to that text where no box is nearer its end. Miro joins a text at its frame,
  // round its words: the nearest text, at most about a line and a half of it away (1.6 lines).
  const blocks = blocksOf(lone)
  const blockAt = blocks.map((block) => (linesOf(block).length > 0 ? { box: boxOf(block.flatMap((t) => [{ x: t.x, y: t.y }, { x: t.x + t.width, y: t.y + t.height }])), height: Math.max(...block.map((t) => t.height)) } : undefined))
  /** The nearest text to a point, if one is near enough and nearer than the outline of `region`. */
  const textNear = (p: Point, region: Region | undefined): number | undefined => {
    let [found, best] = [undefined as number | undefined, region ? distanceToOutline(p, region.points, true) : Infinity]
    blockAt.forEach((block, i) => {
      if (!block) return
      const d = Math.hypot(Math.max(block.box.left - p.x, 0, p.x - block.box.right), Math.max(block.box.top - p.y, 0, p.y - block.box.bottom))
      if (d <= block.height * 1.6 && d < best) [found, best] = [i, d]
    })
    return found
  }
  for (const line of lines) {
    if (joins(line) || line.comment) continue
    line.fromText = textNear(line.ends[0], line.from)
    line.toText = textNear(line.ends[1], line.to)
    if (line.fromText !== undefined) line.from = undefined
    if (line.toText !== undefined) line.to = undefined
  }
  const linked = (line: Line) => {
    const [a, b] = [line.from ?? line.fromText, line.to ?? line.toText]
    return !line.comment && a !== undefined && b !== undefined && a !== b
  }

  // A line that joins no two boxes is kept as drawn, with its arrowheads.
  for (const line of lines) {
    if (linked(line) || line.comment) continue
    loose.push({
      pieces: line.path.pieces,
      paint: paintOf(line.path),
      with: line.heads.map((head) => ({ pieces: head.pieces, paint: paintOf(head) })),
      name: line.heads.length > 0 ? 'Arrow' : 'Line',
    })
  }

  // What each box is: a shape of ours, a plain box, or (an outline none of ours matches, holding
  // nothing) kept as drawn. What is drawn on a plain box draws nothing of ours: it is kept as drawn
  // over it.
  const shapeOf = new Map<Region, BoxShape | 'plain' | 'none'>()
  for (const region of boxes) {
    let shape = commentShape.get(region) ?? outlineOf(region)
    if (shape === 'none' && hasParts(region)) {
      left.frameOutline++
      shape = 'plain'
    }
    shapeOf.set(region, shape)
    // A band across its whole width at its top or bottom is its head, part of it.
    const band = (mark: Mark) => {
      const b = boxOf(mark.points)
      return mark.closed && Math.abs(b.left - region.box.left) < slack && Math.abs(b.right - region.box.right) < slack && (Math.abs(b.top - region.box.top) < slack || Math.abs(b.bottom - region.box.bottom) < slack)
    }
    if (shape === 'plain')
      for (const mark of region.marks.filter((mark) => !band(mark))) loose.push({ pieces: [{ points: mark.points, closed: mark.closed }], paint: mark.paint, with: [], name: mark.closed ? 'Drawing' : 'Line' })
  }

  const elements: DiagramElement[] = []
  const layout: Record<string, DrawnBox> = {}
  const ids = new Map<Region, string>()
  const ordered = [...boxes].sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)
  ordered.forEach((region, i) => ids.set(region, `p${i + 1}`))
  for (const region of ordered) {
    const id = ids.get(region)!
    const shape = shapeOf.get(region)!
    const inside = region.parent && { inside: ids.get(region.parent)! }
    if (shape === 'none') {
      // Kept as drawn (J181): its outline in its colours, what is drawn on it, its text.
      const card = drawnRect(rectOf(region.box))
      const parts: SvgPart[] = [
        { type: 'path', d: piecesPath(region.pieces, card, true), ...svgPaintOf(region) },
        ...region.marks.map((mark): SvgPart => ({ type: 'path', d: piecesPath([mark], card), ...svgPaintOf(mark.paint) })),
        ...[...region.texts].sort((a, b) => a.y - b.y || a.x - b.x).map((text) => textPart(text, card)),
      ]
      elements.push({ id, kind: 'box', name: linesOf(region.texts).join(' ') || 'Shape', ...inside, svg: { width: num(card.width), height: num(card.height), parts } satisfies SvgDrawing })
      layout[id] = card
      continue
    }
    const [name, ...rest] = linesOf(region.texts)
    const fill = shape === 'filledCircle' || region.fill === undefined ? undefined : nearestFillColour(region.fill)
    elements.push({
      id,
      kind: 'box',
      name: name ?? (hasParts(region) ? 'Frame' : 'Shape'),
      ...(rest.length > 0 && { description: rest.join('\n') }),
      ...(shape !== 'plain' && { shape }),
      ...inside,
      ...(fill !== undefined && { fill }),
    })
    layout[id] = rectOf(region.box)
  }
  blocks.forEach((block, i) => {
    const [name, ...rest] = linesOf(block)
    if (name === undefined) return
    const id = `t${i + 1}`
    elements.push({ id, kind: 'box', name, shape: 'text', ...(rest.length > 0 && { description: rest.join('\n') }) })
    layout[id] = rectOf(boxOf(block.flatMap((text) => [{ x: text.x, y: text.y }, { x: text.x + text.width, y: text.y + text.height }])))
  })
  // Figures on their own, kept as drawn (J181), in the frame they lie in.
  const frames = textHolders.filter((region) => hasParts(region) && shapeOf.get(region) !== 'none')
  loose.forEach((figure, i) => {
    const all = [figure, ...figure.with].flatMap((one) => one.pieces.flatMap((piece) => piece.points))
    if (all.length === 0) return
    const bounds = boundsOfPoints(all)
    const card = drawnRect(bounds)
    const holder = frames.find((region) => holds(region.box, boxOf(all), slack))
    const parts = [figure, ...figure.with].map((one): SvgPart => ({ type: 'path', d: piecesPath(one.pieces, card), ...svgPaintOf(one.paint) }))
    const id = `d${i + 1}`
    elements.push({ id, kind: 'box', name: figure.name, ...(holder && { inside: ids.get(holder)! }), svg: { width: num(card.width), height: num(card.height), parts } })
    layout[id] = card
  })
  const idOf = (region: Region | undefined, text: number | undefined) => (region ? ids.get(region)! : `t${text! + 1}`)
  const relationships: Relationship[] = lines.flatMap((line) => {
    if (!linked(line)) return []
    const label = linesOf(line.captions).join(' ')
    const colour = line.path.stroke ? nearestLineColour(line.path.stroke) : undefined
    const style = lineStyleOf(paintOf(line.path))
    return [{ from: idOf(line.from, line.fromText), to: idOf(line.to, line.toText), ...(label !== '' && { label }), ...(colour !== undefined && { colour }), ...(style !== undefined && { line: style }) }]
  })
  return { diagram: { level: 'context', elements, relationships, layout: { boxes: layout, lines: [] } }, left }
}

/** The boxes and connections a page of a Miro board's vector PDF shows, each where the page has it. */
export function miroPdfDiagram(drawing: Drawing): Diagram {
  return readPage(drawing).diagram
}

/** The room between two pages, one under the other. */
const PAGE_GAP = 40

/**
 * Every page of the PDF, one under the other (Miro puts a board on one, a long one on more), for
 * the import: the diagram, and what it left out, in words.
 */
export function miroPdfRead(pages: readonly Drawing[]): TextRead {
  const reads = pages.map(readPage)
  const left = [
    leftOutCounted(
      reads.reduce((sum, read) => sum + read.left.frameOutline, 0),
      'outline of a frame Drillgram has no shape for',
      'outlines of frames Drillgram has no shape for',
    ),
    leftOutCounted(
      reads.reduce((sum, read) => sum + read.left.noLength, 0),
      'line of no length',
      'lines of no length',
    ),
  ]
  if (reads.length === 1) return { diagram: reads[0]!.diagram, left }
  const on = (n: number, id: string) => `page${n + 1}_${id}`
  const boxes: Record<string, DrawnBox> = {}
  let top = 0
  reads.forEach(({ diagram }, n) => {
    for (const [id, box] of Object.entries(diagram.layout?.boxes ?? {})) boxes[on(n, id)] = { ...box, y: box.y + top }
    top += pages[n]!.height + PAGE_GAP
  })
  return {
    diagram: {
      level: 'context',
      elements: reads.flatMap(({ diagram }, n) => diagram.elements.map((e) => ({ ...e, id: on(n, e.id), ...(e.inside !== undefined && { inside: on(n, e.inside) }) }))),
      relationships: reads.flatMap(({ diagram }, n) => diagram.relationships.map((r) => ({ ...r, from: on(n, r.from), to: on(n, r.to) }))),
      layout: { boxes, lines: [] },
    },
    left,
  }
}

/** Every page of the PDF, one under the other: Miro puts a board on one, a long one on more. */
export function miroPdfPagesDiagram(pages: readonly Drawing[]): Diagram {
  return miroPdfRead(pages).diagram
}
