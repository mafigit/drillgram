import { CONNECTION_KEYWORD } from '@drillgram/model'
import type { Point, UmlConnection, UmlEnd } from '@drillgram/model'

// The ends of a UML relationship as UML draws them (J89): at the general end of a generalization
// or realization a hollow triangle, at what a dependency depends on an open arrow, at the whole of
// an aggregation a hollow diamond, of a composition a filled one, at a navigable end an open arrow
// and at one that is not a cross; an include and an extend (UML 3/15) have an open arrow at the target,
// as a dependency, and so is every relationship UML writes with a keyword (`CONNECTION_KEYWORD`:
// a manifestation, a deployment, a package import and merge, J110; an «apply», J111). Beside each end its multiplicity on one side and its role on the other. Drawn
// over the connector's last piece at that end, in the line's colour.

/** What stands at an end. */
export type EndMark = 'none' | 'triangle' | 'filled-triangle' | 'arrow' | 'hollow-diamond' | 'filled-diamond' | 'cross' | 'lightning'

export interface DrawnEnd {
  side: 'source' | 'target'
  mark: EndMark
  /** The path of the mark; none for `none`. */
  path?: string
  /** A hollow mark is filled with the canvas, a filled one with the line's colour. */
  fill?: 'hollow' | 'filled'
  /** The multiplicity and the role, beside the end. */
  texts: { text: string; x: number; y: number; anchor: 'start' | 'middle' | 'end' }[]
}

/** The mark at one end of a relationship. */
export function endMark(uml: UmlConnection, side: 'source' | 'target'): EndMark {
  if (side === 'target' && (uml.metaclass === 'Generalization' || uml.metaclass === 'Realization')) return 'triangle'
  if (side === 'target' && (uml.metaclass === 'Dependency' || uml.metaclass === 'Transition' || CONNECTION_KEYWORD[uml.metaclass] !== undefined)) return 'arrow'
  // A stereotype's extension of a metaclass (UML 15/15): a filled triangle at the metaclass.
  if (side === 'target' && uml.metaclass === 'Extension') return 'filled-triangle'
  // A flow of an activity (J106) runs into an open arrow; one that interrupts has a lightning where it leaves.
  if (uml.metaclass === 'ControlFlow' || uml.metaclass === 'ObjectFlow') return side === 'target' ? 'arrow' : uml.interrupting ? 'lightning' : 'none'
  // A delegation connector (J109) runs into an open arrow at the part or port that does the work;
  // an assembly has its ball and socket in the middle (componentNodes.ts), a plain connector nothing.
  if (uml.metaclass === 'Connector') return side === 'target' && uml.kind === 'delegation' ? 'arrow' : 'none'
  if (uml.metaclass !== 'Association') return 'none'
  const end: UmlEnd | undefined = uml[side]
  if (end?.aggregation === 'composite') return 'filled-diamond'
  if (end?.aggregation === 'shared') return 'hollow-diamond'
  if (end?.navigable === true) return 'arrow'
  if (end?.navigable === false) return 'cross'
  return 'none'
}

/**
 * Whether a relationship is drawn dashed for what it is in UML: a realization, a dependency, what
 * is written with a keyword as a dependency is (an include, an extend, a manifestation, a
 * deployment, a package import and merge, a profile's «apply»), an object flow (J106).
 */
export function umlDashed(uml: UmlConnection | undefined): boolean {
  if (!uml) return false
  return uml.metaclass === 'Realization' || uml.metaclass === 'Dependency' || CONNECTION_KEYWORD[uml.metaclass] !== undefined || uml.metaclass === 'ObjectFlow'
}

const r = (n: number) => Math.round(n * 10) / 10
const at = (p: Point, d: Point, along: number, across: number): Point => ({ x: p.x - d.x * along - d.y * across, y: p.y - d.y * along + d.x * across })
const path = (points: Point[], closed: boolean) => `M ${points.map((p) => `${r(p.x)} ${r(p.y)}`).join(' L ')}${closed ? ' Z' : ''}`

/**
 * The ends of a relationship drawn along these points, from its source to its target. `tip` is
 * where the line meets the card, `d` the way the line runs into it.
 */
export function umlEnds(uml: UmlConnection, points: readonly Point[]): DrawnEnd[] {
  if (points.length < 2) return []
  const ends: [side: 'source' | 'target', tip: Point, before: Point][] = [
    ['source', points[0]!, points[1]!],
    ['target', points.at(-1)!, points.at(-2)!],
  ]
  return ends.map(([side, tip, before]) => {
    const length = Math.hypot(tip.x - before.x, tip.y - before.y) || 1
    const d = { x: (tip.x - before.x) / length, y: (tip.y - before.y) / length }
    const mark = endMark(uml, side)
    const drawn: DrawnEnd = { side, mark, texts: [] }
    if (mark === 'triangle' || mark === 'filled-triangle') Object.assign(drawn, { path: path([tip, at(tip, d, 14, 8), at(tip, d, 14, -8)], true), fill: mark === 'triangle' ? 'hollow' : 'filled' })
    if (mark === 'hollow-diamond' || mark === 'filled-diamond') {
      Object.assign(drawn, { path: path([tip, at(tip, d, 9, 5.5), at(tip, d, 18, 0), at(tip, d, 9, -5.5)], true), fill: mark === 'filled-diamond' ? 'filled' : 'hollow' })
    }
    if (mark === 'arrow') drawn.path = path([at(tip, d, 11, 6), tip, at(tip, d, 11, -6)], false)
    if (mark === 'cross') drawn.path = `${path([at(tip, d, 8, 4), at(tip, d, 16, -4)], false)} ${path([at(tip, d, 8, -4), at(tip, d, 16, 4)], false)}`
    // A zigzag across the line, a little way from the card: UML's lightning of an interrupting edge.
    if (mark === 'lightning') drawn.path = path([at(tip, d, 10, 0), at(tip, d, 16, 6), at(tip, d, 20, -6), at(tip, d, 26, 0)], false)
    // Beside the end, clear of its mark: the multiplicity on one side of the line, the role on the other.
    const end = uml[side]
    const room = mark === 'none' ? 12 : 26
    const beside = (text: string | undefined, way: 1 | -1) => {
      if (!text) return
      const place = at(tip, d, room, 9 * way)
      // Text grows away from the line: to the side the offset points to.
      const across = { x: -d.y * way, y: d.x * way }
      const anchor = Math.abs(across.x) < 0.5 ? 'middle' : across.x > 0 ? 'start' : 'end'
      drawn.texts.push({ text, x: r(place.x), y: r(place.y + (Math.abs(across.y) > 0.5 ? 4 * Math.sign(across.y) : 0)), anchor })
    }
    beside(end?.multiplicity, 1)
    beside(end?.role, -1)
    // A flow's guard, in brackets, beside where it leaves (J106).
    if (side === 'source' && uml.guard) beside(`[${uml.guard}]`, 1)
    return drawn
  })
}
