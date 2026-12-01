// A force-directed layout (J98), small and our own: nodes push each other apart, links pull their
// ends together, a gentle pull keeps it all near the middle. Deterministic: the same graph and
// seed give the same places, so the drawing does not jump from one opening to the next and a test
// can say where things are. It runs in a web worker (apps/web/src/workers/graph.worker.ts): for a
// large model it takes longer than a frame.

/** What is laid out: nodes by id, links between them. */
export interface ForceInput {
  nodes: readonly { id: string }[]
  links: readonly { from: string; to: string; /** How hard it pulls, 1 by default. */ strength?: number }[]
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

/** How far apart linked nodes like to be, and how near any two may come, in px. */
const LINK = 180
const ROOM = 120

/** Places for every node, its middle; the graph's middle near (0, 0). */
export function forceLayout(input: ForceInput): Record<string, ForcePlace> {
  const { nodes } = input
  const count = nodes.length
  if (count === 0) return {}
  const next = random(input.seed ?? 1)
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  // Start on a spiral (as d3 does), a little shaken by the seed: no two nodes on one point.
  const x = new Float64Array(count)
  const y = new Float64Array(count)
  const vx = new Float64Array(count)
  const vy = new Float64Array(count)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const radius = 40 * Math.sqrt(0.5 + i)
    const angle = i * golden + next() * 0.5
    x[i] = radius * Math.cos(angle)
    y[i] = radius * Math.sin(angle)
  }
  const links = input.links.flatMap((link) => {
    const a = index.get(link.from)
    const b = index.get(link.to)
    return a === undefined || b === undefined || a === b ? [] : [{ a, b, strength: link.strength ?? 1 }]
  })
  const degree = new Float64Array(count)
  for (const { a, b } of links) {
    degree[a]! += 1
    degree[b]! += 1
  }
  const iterations = input.iterations ?? 300
  let alpha = 1
  const decay = 1 - Math.pow(0.001, 1 / iterations)
  for (let step = 0; step < iterations; step++) {
    // Every two nodes push each other apart, more the nearer they are; nearer than ROOM, harder.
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
        const d = Math.sqrt(d2)
        let push = (-60000 * alpha) / d2
        if (d < ROOM) push -= ((ROOM - d) / d) * 0.5
        const fx = (dx / d) * push
        const fy = (dy / d) * push
        vx[i]! += fx
        vy[i]! += fy
        vx[j]! -= fx
        vy[j]! -= fy
      }
    }
    // A link pulls its ends to LINK apart, less for a node with many links.
    for (const { a, b, strength } of links) {
      const dx = x[b]! + vx[b]! - x[a]! - vx[a]!
      const dy = y[b]! + vy[b]! - y[a]! - vy[a]!
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-3
      const pull = ((d - LINK) / d) * alpha * strength * 0.5
      const share = degree[a]! / (degree[a]! + degree[b]!)
      vx[b]! -= dx * pull * share
      vy[b]! -= dy * pull * share
      vx[a]! += dx * pull * (1 - share)
      vy[a]! += dy * pull * (1 - share)
    }
    // A gentle pull to the middle keeps parts that are not linked near the rest.
    for (let i = 0; i < count; i++) {
      vx[i]! -= x[i]! * 0.005 * alpha
      vy[i]! -= y[i]! * 0.005 * alpha
      x[i]! += vx[i]!
      y[i]! += vy[i]!
      vx[i]! *= 0.6
      vy[i]! *= 0.6
    }
    alpha -= alpha * decay
  }
  // Whole pixels: the places read the same in every browser and in a test.
  return Object.fromEntries(nodes.map((node, i) => [node.id, { x: Math.round(x[i]!), y: Math.round(y[i]!) }]))
}
