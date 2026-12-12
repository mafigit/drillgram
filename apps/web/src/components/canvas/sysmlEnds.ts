import { isInterconnectionFlow } from '@drillgram/model'
import type { Point, SysmlConnection } from '@drillgram/model'

// The ends of a SysML v2 relationship as its graphical notation draws them (SysML 1/10): at the
// general end of a specialization and at the subsetted end of a subsetting a hollow triangle; at
// the type of a feature typing the same with two dots beside it; at the redefined end of a
// redefinition the same with a bar across the line; at the supplier of a dependency an open arrow,
// the line dashed; and at the owner of a composite membership a filled diamond. Drawn over the
// connector's last piece at that end, in the line's colour.

/** What stands at an end. */
export type SysmlEndMark = 'none' | 'triangle' | 'typing' | 'redefinition' | 'arrow' | 'filled-diamond' | 'filled-arrow'

export interface DrawnSysmlEnd {
  side: 'source' | 'target'
  mark: SysmlEndMark
  /** The path of the mark; none for `none`. */
  path?: string
  /** A hollow mark is filled with the canvas, a filled one with the line's colour. */
  fill?: 'hollow' | 'filled'
  /** What goes with the mark, drawn in the line's colour: a feature typing's two dots, a redefinition's bar. */
  extra?: string
}

/** The mark at one end of a SysML relationship. */
export function sysmlEndMark(sysml: SysmlConnection, side: 'source' | 'target'): SysmlEndMark {
  if (sysml.metaclass === 'FeatureMembership') return side === 'source' ? 'filled-diamond' : 'none'
  if (side === 'source') return 'none'
  switch (sysml.metaclass) {
    case 'Specialization':
    case 'Subsetting':
      return 'triangle'
    case 'FeatureTyping':
      return 'typing'
    case 'Redefinition':
      return 'redefinition'
    case 'Dependency':
    // SysML 5/10: satisfy, verify, derivation and refinement, each with its keyword on the line.
    case 'Satisfy':
    case 'Verify':
    case 'Derivation':
    case 'Refinement':
    // SysML 7/10: a require that names a requirement, «require» on the line.
    case 'Require':
    // #103: an assume that names a requirement, «assume» on the line.
    case 'Assume':
    // A succession and a transition (SysML 6/10): an open arrow at what comes next, the line solid.
    case 'Succession':
    case 'Transition':
    // SysML 7/10: an include, «include» on the line.
    case 'Include':
    // An allocation and an allocation def (SysML 8/10): dashed, an open arrow at what it is allocated to.
    case 'AllocationUsage':
    case 'AllocationDefinition':
      return 'arrow'
    // SysML 4/10: a flow's arrow points the way its item flows; a connection, an interface and a binding have none.
    default:
      return isInterconnectionFlow(sysml.metaclass) ? 'filled-arrow' : 'none'
  }
}

/** Whether a SysML relationship is drawn dashed for what it is: a dependency. */
export function sysmlDashed(sysml: SysmlConnection | undefined): boolean {
  return sysml !== undefined && DASHED.has(sysml.metaclass)
}

/** The relationships drawn dashed: a dependency, those of requirements (SysML 5/10), a succession flow, an include, and allocations (SysML 8/10). */
const DASHED = new Set(['Dependency', 'Satisfy', 'Verify', 'Derivation', 'Refinement', 'Require', 'Assume', 'SuccessionFlowUsage', 'Include', 'AllocationUsage', 'AllocationDefinition'])

const r = (n: number) => Math.round(n * 10) / 10
const at = (p: Point, d: Point, along: number, across: number): Point => ({ x: p.x - d.x * along - d.y * across, y: p.y - d.y * along + d.x * across })
const path = (points: Point[], closed: boolean) => `M ${points.map((p) => `${r(p.x)} ${r(p.y)}`).join(' L ')}${closed ? ' Z' : ''}`
/** A small filled dot, as a path. */
const dot = (centre: Point, radius = 1.6) => `M ${r(centre.x - radius)} ${r(centre.y)} a ${radius} ${radius} 0 1 0 ${r(2 * radius)} 0 a ${radius} ${radius} 0 1 0 ${r(-2 * radius)} 0`

/**
 * The ends of a SysML relationship drawn along these points, from its source to its target. `tip`
 * is where the line meets the card, `d` the way the line runs into it.
 */
export function sysmlEnds(sysml: SysmlConnection, points: readonly Point[]): DrawnSysmlEnd[] {
  if (points.length < 2) return []
  const ends: [side: 'source' | 'target', tip: Point, before: Point][] = [
    ['source', points[0]!, points[1]!],
    ['target', points.at(-1)!, points.at(-2)!],
  ]
  return ends.map(([side, tip, before]) => {
    const length = Math.hypot(tip.x - before.x, tip.y - before.y) || 1
    const d = { x: (tip.x - before.x) / length, y: (tip.y - before.y) / length }
    const mark = sysmlEndMark(sysml, side)
    const drawn: DrawnSysmlEnd = { side, mark }
    if (mark === 'triangle' || mark === 'typing' || mark === 'redefinition') Object.assign(drawn, { path: path([tip, at(tip, d, 14, 8), at(tip, d, 14, -8)], true), fill: 'hollow' })
    // Two dots past the triangle's base, one each side of the line: "defined by".
    if (mark === 'typing') drawn.extra = `${dot(at(tip, d, 19, 5))} ${dot(at(tip, d, 19, -5))}`
    // A bar across the line past the triangle's base: "redefines".
    if (mark === 'redefinition') drawn.extra = path([at(tip, d, 18, 8), at(tip, d, 18, -8)], false)
    if (mark === 'filled-diamond') Object.assign(drawn, { path: path([tip, at(tip, d, 9, 5.5), at(tip, d, 18, 0), at(tip, d, 9, -5.5)], true), fill: 'filled' })
    if (mark === 'arrow') drawn.path = path([at(tip, d, 11, 6), tip, at(tip, d, 11, -6)], false)
    if (mark === 'filled-arrow') Object.assign(drawn, { path: path([tip, at(tip, d, 12, 6), at(tip, d, 12, -6)], true), fill: 'filled' })
    return drawn
  })
}

/** A flow or a message a connection carries (SysML 4/10's gaps), as drawn on its line. */
export interface DrawnSysmlFlow {
  kind: 'flow' | 'message'
  /** Along the line from its source to its target, or back. */
  direction: 'forward' | 'back'
  /** A small filled arrow head, closed. */
  path: string
}

/** How far apart the arrows of the flows a line carries stand, along it. */
const FLOW_GAP = 18

/**
 * The flows and messages a connection or an interface carries, each a small filled arrow on its
 * line pointing the way it runs, one after the other around a third of the way along it from its
 * source, clear of the label in the middle. None for a line that carries none.
 */
export function sysmlFlowMarks(sysml: SysmlConnection, points: readonly Point[]): DrawnSysmlFlow[] {
  const flows = sysml.flows ?? []
  if (flows.length === 0 || points.length < 2) return []
  const pieces = points.slice(1).map((point, at) => ({ from: points[at]!, to: point, length: Math.hypot(point.x - points[at]!.x, point.y - points[at]!.y) }))
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0)
  /** The point at a distance along the line, and the way the line runs there. */
  const along = (distance: number): { at: Point; d: Point } => {
    let left = Math.max(0, Math.min(total, distance))
    for (const piece of pieces) {
      if (left <= piece.length || piece === pieces.at(-1)) {
        const length = piece.length || 1
        const d = { x: (piece.to.x - piece.from.x) / length, y: (piece.to.y - piece.from.y) / length }
        return { at: { x: piece.from.x + d.x * left, y: piece.from.y + d.y * left }, d }
      }
      left -= piece.length
    }
    return { at: points[0]!, d: { x: 1, y: 0 } }
  }
  const start = total / 3 - ((flows.length - 1) * FLOW_GAP) / 2
  return flows.map((flow, index) => {
    const { at: centre, d } = along(start + index * FLOW_GAP)
    const way = flow.isReversed ? { x: -d.x, y: -d.y } : d
    const tip = { x: centre.x + way.x * 5, y: centre.y + way.y * 5 }
    return { kind: flow.kind, direction: flow.isReversed ? 'back' : 'forward', path: path([tip, at(tip, way, 10, 5), at(tip, way, 10, -5)], true) }
  })
}
