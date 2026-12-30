import { boundsOf, cornerOf, growByCard, growByConnector, nothing } from './drawing'
import type { Bounds } from './drawing'
import type { DisplayList, Measure } from './display'
import type { Scene } from './scene'

// A part of a diagram drawn by itself, for an agent that looks closer (J201). All of it is said in the coordinates the
// cards stand in, which are those read_diagram answers. The core has the same in src/display/part.rs.

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/** What is asked for: an area, or what is around cards (by their ids) and frames. */
export type Asked = { area: Area } | { around: readonly (string | Area)[] }

/** A part: what of the scene is drawn there, the area it shows, and what all of the diagram takes. */
export interface Part {
  scene: Scene
  area: Area
  whole: Area
}

/** The room left around boxes that are asked for, so that the ends of their lines are seen and what they say. */
const AROUND = 48
/** The room the whole diagram has around it. */
const MARGIN = 24
/** How far something may be drawn beyond what it is counted to reach: a sign at the end of a line, a shadow, a stroke. */
const BEYOND = 32

/** Bounds with room around them, in whole pixels. */
function roomy({ left, top, right, bottom }: Bounds, room: number): Area {
  const [x, y] = [Math.floor(left - room), Math.floor(top - room)]
  return { x, y, width: Math.ceil(right + room) - x, height: Math.ceil(bottom + room) - y }
}

const boundsOfArea = ({ x, y, width, height }: Area): Bounds => ({ left: x, top: y, right: x + width, bottom: y + height })

/** What all of the diagram takes. */
export const wholeOf = (scene: Scene, measure: Measure): Area => roomy(boundsOf(scene, measure), MARGIN)

/** The area a picture of the whole shows, its title and its key too. */
export function areaOf(scene: Scene, measure: Measure, { width, height }: Pick<DisplayList, 'width' | 'height'>): Area {
  const { x, y } = cornerOf(boundsOf(scene, measure))
  const short = (value: number) => Math.round(value * 100) / 100
  return { x: short(x), y: short(y), width, height }
}

const inWords = ({ x, y, width, height }: Area) => `x ${x}, y ${y}, width ${width}, height ${height}`

/** The part of a scene that is asked for, cut to the diagram. */
export function partOf(scene: Scene, measure: Measure, asked: Asked): Part {
  const whole = wholeOf(scene, measure)
  const wanted = 'area' in asked ? roomy(boundsOfArea(asked.area), 0) : aroundOf(scene, measure, asked.around)
  const [x, y] = [Math.max(whole.x, wanted.x), Math.max(whole.y, wanted.y)]
  const area = { x, y, width: Math.min(whole.x + whole.width, wanted.x + wanted.width) - x, height: Math.min(whole.y + whole.height, wanted.y + wanted.height) - y }
  if (area.width <= 0 || area.height <= 0) throw new Error(`This area is outside of the diagram, which takes ${inWords(whole)}. Ask for one in it, or for boxes by name.`)
  return { scene: sceneIn(scene, measure, area), area, whole }
}

function aroundOf(scene: Scene, measure: Measure, around: readonly (string | Area)[]): Area {
  const bounds = nothing()
  const cards = new Map(scene.cards.map((card) => [card.id, card]))
  for (const one of around) {
    const { left, top, right, bottom } = typeof one === 'string' ? reachOf((reach) => growByCard(reach, cards.get(one)!, measure)) : boundsOfArea(one)
    Object.assign(bounds, { left: Math.min(bounds.left, left), top: Math.min(bounds.top, top), right: Math.max(bounds.right, right), bottom: Math.max(bounds.bottom, bottom) })
  }
  return roomy(bounds, AROUND)
}

function reachOf(grow: (bounds: Bounds) => void): Bounds {
  const bounds = nothing()
  grow(bounds)
  return bounds
}

/** A scene with only what is seen in an area, or may be: a large diagram's other cards and lines would be drawn for nothing. */
function sceneIn(scene: Scene, measure: Measure, area: Area): Scene {
  const near = ({ left, top, right, bottom }: Bounds) =>
    left <= area.x + area.width + BEYOND && right >= area.x - BEYOND && top <= area.y + area.height + BEYOND && bottom >= area.y - BEYOND
  const between = (a: { x: number; y: number }, b: { x: number; y: number }): Bounds => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) })
  return {
    ...scene,
    cards: scene.cards.filter((card) => near(reachOf((bounds) => growByCard(bounds, card, measure)))),
    // A line to the frame says its course in its path alone.
    connectors: scene.connectors.filter((line) => line.points.length === 0 || near(reachOf((bounds) => growByConnector(bounds, line, measure)))),
    ...(scene.tethers && { tethers: scene.tethers.filter(({ from, to }) => near(between(from, to))) }),
    ...(scene.groups && { groups: scene.groups.filter((group) => near(boundsOfArea(group))) }),
  }
}
