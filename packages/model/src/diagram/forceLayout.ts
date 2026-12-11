// A force-directed layout (J98), small and our own, in the manner of d3-force and of the graph
// view of note apps such as Obsidian: every two nodes push each other apart, a push that falls off
// with distance (as charges do) and so spreads the whole; a link pulls its ends to a length
// between their boxes, a link to a node with many links less hard, so a hub does not heap its
// neighbours on each other; a weak pull to the middle keeps loose parts near the rest. Nodes linked
// among themselves so draw together, as clusters, with room around them. In the second half of
// the steps no two boxes come nearer than GAP: before, they may pass through each other.
//
// The forces only refine a first drawing in which the graph is already untangled: classical
// multidimensional scaling of how many links apart every two nodes are (a chain starts as a line,
// not wound on a spiral, which forces cannot undo), each part linked together on its own, the
// parts side by side. From TRIES starts, a little shaken each, the drawing whose lines cross least
// is kept.
//
// Deterministic: the same graph and seed give the same places, so the drawing does not jump from
// one opening to the next and a test can say where things are. It runs in a web worker
// (apps/web/src/workers/graph.worker.ts): for a large model it takes longer than a frame.

/** What is laid out: nodes by id and size, links between them. */
export interface ForceInput {
  /** A node and the size of the box it is drawn as: 120 by 44 px when not given. */
  nodes: readonly { id: string; width?: number; height?: number }[]
  links: readonly {
    from: string
    to: string
    /** How hard it pulls, 1 by default. */
    strength?: number
    /** How long it likes to be between the edges of its boxes, in px; LINK by default. */
    length?: number
  }[]
  /** The start of the random places. */
  seed?: number
  /** How many steps the simulation takes; 300 by default. */
  iterations?: number
}

export interface ForcePlace {
  x: number
  y: number
}

/** A small, seeded random number generator (mulberry32): the same seed, the same numbers. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** How long a link likes to be between the edges of its boxes, in px. */
export const LINK = 80
/** The least room between two boxes, in px. */
export const GAP = 24
/** How hard every two nodes push each other apart. */
const REPEL = 1200
/** How hard the middle pulls. */
const CENTRE = 0.04
/** The share of the steps after which boxes keep GAP apart. */
const SOLID = 0.5
/** How far apart, in px, the first drawing puts two linked nodes. */
const HOP = 200
/** How many drawings are made, from starts shaken differently; the one that crosses least is kept. */
const TRIES = 3

interface Link {
  a: number
  b: number
  strength: number
  length: number
}

/** Places for every node, its middle; the graph's middle near (0, 0). */
export function forceLayout(input: ForceInput): Record<string, ForcePlace> {
  const { nodes } = input
  if (nodes.length === 0) return {}
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const width = Float64Array.from(nodes, (node) => node.width ?? 120)
  const height = Float64Array.from(nodes, (node) => node.height ?? 44)
  const links = input.links.flatMap((link): Link[] => {
    const a = index.get(link.from)
    const b = index.get(link.to)
    return a === undefined || b === undefined || a === b ? [] : [{ a, b, strength: link.strength ?? 1, length: link.length ?? LINK }]
  })
  const next = random(input.seed ?? 1)
  const start = firstDrawing(nodes.length, links, next)
  let best: { x: Float64Array; y: Float64Array; crossings: number } | undefined
  for (let attempt = 0; attempt < TRIES && best?.crossings !== 0; attempt++) {
    const drawing = simulate(start, width, height, links, input.iterations ?? 300, next)
    const crossings = crossingsOf(drawing.x, drawing.y, links)
    if (!best || crossings < best.crossings) best = { ...drawing, crossings }
  }
  // Whole pixels: the places read the same in every browser and in a test.
  return Object.fromEntries(nodes.map((node, i) => [node.id, { x: Math.round(best!.x[i]!), y: Math.round(best!.y[i]!) }]))
}

/** The forces at work on a start, a little shaken, until the boxes rest. */
function simulate(
  start: { x: Float64Array; y: Float64Array },
  width: Float64Array,
  height: Float64Array,
  links: readonly Link[],
  iterations: number,
  next: () => number,
): { x: Float64Array; y: Float64Array } {
  const count = width.length
  // Shaken by a tenth of a link, so that no two nodes start on one point.
  const x = start.x.map((at) => at + (next() - 0.5) * HOP * 0.1)
  const y = start.y.map((at) => at + (next() - 0.5) * HOP * 0.1)
  const vx = new Float64Array(count)
  const vy = new Float64Array(count)
  const degree = new Float64Array(count)
  for (const { a, b } of links) {
    degree[a]! += 1
    degree[b]! += 1
  }
  let alpha = 1
  const decay = 1 - Math.pow(0.001, 1 / iterations)
  for (let step = 0; step < iterations; step++) {
    // A link pulls its ends to its length between the edges of their boxes, along the line from
    // middle to middle; the end with fewer links moves more.
    for (const { a, b, strength, length } of links) {
      const dx = x[b]! + vx[b]! - x[a]! - vx[a]!
      const dy = y[b]! + vy[b]! - y[a]! - vy[a]!
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-3
      const reach = length + toEdge(width[a]!, height[a]!, dx / d, dy / d) + toEdge(width[b]!, height[b]!, dx / d, dy / d)
      const pull = (((d - reach) / d) * alpha * strength) / Math.min(degree[a]!, degree[b]!)
      const share = degree[a]! / (degree[a]! + degree[b]!)
      vx[b]! -= dx * pull * share
      vy[b]! -= dy * pull * share
      vx[a]! += dx * pull * (1 - share)
      vy[a]! += dy * pull * (1 - share)
    }
    // Every two nodes push each other apart, less the further they are.
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        let dx = x[j]! - x[i]!
        let dy = y[j]! - y[i]!
        let d2 = dx * dx + dy * dy
        if (d2 < 1e-6) {
          dx = (next() - 0.5) * 1e-3
          dy = (next() - 0.5) * 1e-3
          d2 = dx * dx + dy * dy
        }
        const push = (REPEL * alpha) / Math.max(d2, 400)
        vx[i]! -= dx * push
        vy[i]! -= dy * push
        vx[j]! += dx * push
        vy[j]! += dy * push
      }
    }
    // A weak pull to the middle keeps parts that are not linked near the rest.
    for (let i = 0; i < count; i++) {
      vx[i]! -= x[i]! * CENTRE * alpha
      vy[i]! -= y[i]! * CENTRE * alpha
      x[i]! += vx[i]!
      y[i]! += vy[i]!
      vx[i]! *= 0.6
      vy[i]! *= 0.6
    }
    if (step >= iterations * SOLID) separate(x, y, width, height, 0.5)
    alpha -= alpha * decay
  }
  // Last, until none is: no two boxes nearer than GAP.
  for (let round = 0; round < 100 && separate(x, y, width, height, 1); round++);
  return { x, y }
}

/**
 * A first drawing: each part of the graph that is linked together on its own (`scaled`), the
 * largest first, packed in rows about as wide as they are tall, HOP px apart.
 */
function firstDrawing(count: number, links: readonly Link[], next: () => number): { x: Float64Array; y: Float64Array } {
  const near: number[][] = Array.from({ length: count }, () => [])
  for (const { a, b } of links) {
    near[a]!.push(b)
    near[b]!.push(a)
  }
  // The parts: nodes a way of links leads between.
  const partOf = new Int32Array(count).fill(-1)
  const parts: number[][] = []
  for (let first = 0; first < count; first++) {
    if (partOf[first] !== -1) continue
    const part = [first]
    partOf[first] = parts.length
    for (let k = 0; k < part.length; k++) {
      for (const to of near[part[k]!]!) {
        if (partOf[to] !== -1) continue
        partOf[to] = parts.length
        part.push(to)
      }
    }
    parts.push(part)
  }
  parts.sort((p, q) => q.length - p.length)
  const drawn = parts.map((part) => {
    const at = scaled(part, near, next)
    const left = Math.min(...at.x)
    const top = Math.min(...at.y)
    return { part, x: at.x.map((v) => v - left), y: at.y.map((v) => v - top), width: Math.max(...at.x) - left, height: Math.max(...at.y) - top }
  })
  const row = Math.max(...drawn.map((d) => d.width), Math.sqrt(drawn.reduce((sum, d) => sum + (d.width + HOP) * (d.height + HOP), 0)))
  const x = new Float64Array(count)
  const y = new Float64Array(count)
  let left = 0
  let top = 0
  let tallest = 0
  for (const d of drawn) {
    if (left > 0 && left + d.width > row) {
      left = 0
      top += tallest + HOP
      tallest = 0
    }
    d.part.forEach((node, k) => {
      x[node] = left + d.x[k]!
      y[node] = top + d.y[k]!
    })
    left += d.width + HOP
    tallest = Math.max(tallest, d.height)
  }
  // The middle on (0, 0).
  const midX = (Math.min(...x) + Math.max(...x)) / 2
  const midY = (Math.min(...y) + Math.max(...y)) / 2
  return { x: x.map((v) => v - midX), y: y.map((v) => v - midY) }
}

/**
 * A part of the graph drawn HOP px to a link: classical multidimensional scaling of how many links
 * apart every two of its nodes are, along the two axes that keep most of it. The axes are found by
 * power iteration from a seeded start, on the matrix shifted by a bound of its eigenvalues, so the
 * largest are found and not a negative one (links apart are no distances of a plane).
 */
function scaled(part: readonly number[], near: readonly number[][], next: () => number): { x: number[]; y: number[] } {
  const count = part.length
  if (count === 1) return { x: [0], y: [0] }
  const local = new Map(part.map((node, k) => [node, k]))
  // Links apart, breadth first from every node; the squares of them.
  const b = new Float64Array(count * count)
  const hops = new Int32Array(count)
  const queue = new Int32Array(count)
  for (let from = 0; from < count; from++) {
    hops.fill(-1)
    hops[from] = 0
    let head = 0
    let tail = 0
    queue[tail++] = from
    while (head < tail) {
      const at = queue[head++]!
      for (const node of near[part[at]!]!) {
        const to = local.get(node)!
        if (hops[to] !== -1) continue
        hops[to] = hops[at]! + 1
        queue[tail++] = to
      }
    }
    for (let to = 0; to < count; to++) b[from * count + to] = hops[to]! ** 2
  }
  // Centred twice: B = -1/2 J D² J.
  const means = new Float64Array(count)
  let mean = 0
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) means[i]! += b[i * count + j]! / count
    mean += means[i]! / count
  }
  let shift = 0
  for (let i = 0; i < count; i++) {
    let row = 0
    for (let j = 0; j < count; j++) {
      b[i * count + j] = -0.5 * (b[i * count + j]! - means[i]! - means[j]! + mean)
      row += Math.abs(b[i * count + j]!)
    }
    shift = Math.max(shift, row)
  }
  const units: number[][] = []
  const axes: number[][] = []
  for (let axis = 0; axis < 2; axis++) {
    let v = Array.from({ length: count }, () => next() - 0.5)
    let value = 0
    for (let round = 0; round < 200; round++) {
      const w = v.map((c) => c * shift)
      for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) w[i]! += b[i * count + j]! * v[j]!
      // Not along an axis already found.
      for (const other of units) {
        let dot = 0
        for (let i = 0; i < count; i++) dot += w[i]! * other[i]!
        for (let i = 0; i < count; i++) w[i]! -= dot * other[i]!
      }
      let norm = 0
      for (const c of w) norm += c * c
      norm = Math.sqrt(norm)
      if (norm < 1e-9) break
      value = norm - shift
      v = w.map((c) => c / norm)
    }
    units.push(v)
    axes.push(v.map((c) => c * Math.sqrt(Math.max(0, value)) * HOP))
  }
  return { x: axes[0]!, y: axes[1]! }
}

/** How many two links cross, drawn from middle to middle; links that share a node never do. */
function crossingsOf(x: Float64Array, y: Float64Array, links: readonly Link[]): number {
  const turn = (p: number, q: number, r: number) => Math.sign((x[q]! - x[p]!) * (y[r]! - y[p]!) - (y[q]! - y[p]!) * (x[r]! - x[p]!))
  let crossings = 0
  for (let i = 0; i < links.length; i++) {
    for (let j = i + 1; j < links.length; j++) {
      const { a, b } = links[i]!
      const { a: c, b: d } = links[j]!
      if (a === c || a === d || b === c || b === d) continue
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) crossings++
    }
  }
  return crossings
}

/** How far it is from the middle of a box to its edge, in a direction (a unit vector). */
function toEdge(width: number, height: number, ux: number, uy: number): number {
  return Math.min(ux === 0 ? Infinity : width / 2 / Math.abs(ux), uy === 0 ? Infinity : height / 2 / Math.abs(uy))
}

/**
 * Moves apart, along the shorter way out, every two boxes nearer to each other than GAP, by
 * `share` of how far they are in. Whether any were.
 */
function separate(x: Float64Array, y: Float64Array, width: Float64Array, height: Float64Array, share: number): boolean {
  let any = false
  for (let i = 0; i < x.length; i++) {
    for (let j = i + 1; j < x.length; j++) {
      const dx = x[j]! - x[i]!
      const dy = y[j]! - y[i]!
      const inX = (width[i]! + width[j]!) / 2 + GAP - Math.abs(dx)
      const inY = (height[i]! + height[j]!) / 2 + GAP - Math.abs(dy)
      if (inX <= 0.5 || inY <= 0.5) continue
      any = true
      if (inX < inY) {
        const move = ((dx < 0 ? -1 : 1) * inX * share) / 2
        x[i]! -= move
        x[j]! += move
      } else {
        const move = ((dy < 0 ? -1 : 1) * inY * share) / 2
        y[i]! -= move
        y[j]! += move
      }
    }
  }
  return any
}
