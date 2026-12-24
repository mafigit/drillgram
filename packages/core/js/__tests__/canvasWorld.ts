// What the checks of the canvas's rules share (#119): the diagrams they are asked about, and every
// rule of the core asked beside the reference's own, apps/web `components/canvas/` and Vue Flow,
// compared as JSON text: every number to its last bit, every key in its order.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'
import { cardsWithin } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { placeBeside, placeDocked } from '../../../../apps/web/src/components/canvas/barPlace'
import { apart, farNameSize, inSight, litFontAt, minimapOf, onCanvas, panelsOver, partShown, sameView, underKey, viewShowing, FAR, FAR_LABELS } from '../../../../apps/web/src/components/canvas/camera'
import { alongToolbar, nearestThatWay, rovingCards, toolbarButtons } from '../../../../apps/web/src/components/canvas/cardFocus'
import { boxOfPlace, farLabelFont, farLabels, litLabels, outOfTheWay, pointedLabel, shortLabel } from '../../../../apps/web/src/components/canvas/farLabels'
import type { FarLabel, FarLabelInput, Placed } from '../../../../apps/web/src/components/canvas/farLabels'
import { coveredStrip, placeFit, toolbarRoom } from '../../../../apps/web/src/components/canvas/fit'
import type { FitRoom } from '../../../../apps/web/src/components/canvas/fit'
import { farBoundaryFont, farGroupFont } from '../../../../apps/web/src/components/canvas/frameNames'
import { focusOf, leavingWith, movingWith } from '../../../../apps/web/src/components/canvas/selectionFocus'
import { counted } from './sideBySide'
import type { Counts } from './sideBySide'
import type { Camera, CanvasBox, CanvasPoint, CanvasSize, ClientMeasure, Core } from '../index'
import { drawnFor, seeded } from './byName'
import { sceneIn, sceneName } from './corpus'

export { seeded }

export type Random = () => number
export const oneOf = <T>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!

/** A diagram with more cards than this is asked about on one canvas, not on each. */
export const LARGE = 60
const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

/**
 * Every view of the scene corpus, each drawing once however many cases show it. The model's
 * history and tutorials specs let one diagram grow a box at a time to 1,000: past 60 cards, where
 * the reference takes a second for a fit, every 20th of them. What is drawn on a view is seeded by
 * its drawing (`scene`), which is the same in whichever file it comes first.
 */
export async function* corpusViews(): AsyncGenerator<{ name: string; scene: string; workspace: Workspace; view: string }> {
  expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scenes:record').toBe(true)
  const seen = new Set<string>()
  for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()) {
    for await (const line of createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })) {
      if (line === '') continue
      const scene = sceneIn(line)
      const key = createHash('sha1').update(JSON.stringify([scene.cards, scene.connectors, scene.groups, scene.boundary, scene.enclosing])).digest('base64')
      if (seen.has(key)) continue
      seen.add(key)
      const cards = (scene.cards as unknown[]).length
      if (cards > LARGE && cards % 20 !== 0) continue
      const { workspace, view } = JSON.parse(`${sceneName(line)}}`) as { workspace: Workspace; view: string }
      yield { name: `${file} ${view}`, scene: key, workspace, view }
    }
  }
}

/** A canvas as large as a phone's, a tablet's upright and lying, a desktop's. */
export const CANVASES = {
  phone: { width: 390, height: 700 },
  upright: { width: 820, height: 1050 },
  lying: { width: 1180, height: 700 },
  desktop: { width: 1440, height: 850 },
} as const satisfies Record<string, CanvasSize>

// Vue Flow's own functions and d3's zoom under it: `@xyflow/system`, the reference of these checks alone.
interface VueFlow {
  getNodesInside(nodes: Map<string, object>, rect: CanvasBox, transform: [number, number, number], partially: boolean, selectable: boolean): { id: string }[]
  getNodesBounds(nodes: object[]): CanvasBox
  getViewportForBounds(bounds: CanvasBox, width: number, height: number, min: number, max: number, padding: object): Camera
}
interface Zoomer {
  (): Zoomer
  extent(e: [[number, number], [number, number]]): Zoomer
  scaleExtent(e: [number, number]): Zoomer
  scaleTo(on: unknown, k: number, at?: [number, number]): void
  scaleBy(on: unknown, k: number, at?: [number, number]): void
  translateBy(on: unknown, x: number, y: number): void
}
export interface Flowing {
  system: VueFlow
  zoomed(camera: Camera, canvas: CanvasSize, limits: { min: number; max: number }, o: { to?: number; by?: number; at?: CanvasPoint }): Camera
}
export async function vueFlow(): Promise<Flowing> {
  const system = createRequire(import.meta.url).resolve('@xyflow/system')
  const ofSystem = createRequire(system)
  const { zoom, ZoomTransform } = (await import(ofSystem.resolve('d3-zoom'))) as { zoom: () => Zoomer; ZoomTransform: new (k: number, x: number, y: number) => { k: number; x: number; y: number } }
  const { select } = (await import(ofSystem.resolve('d3-selection'))) as { select: (on: unknown) => unknown }
  return {
    system: (await import(system)) as VueFlow,
    zoomed(camera, { width, height }, { min, max }, { to, by, at }) {
      const pane = { __zoom: new ZoomTransform(camera.zoom, camera.x, camera.y) }
      const zoomer = zoom().extent([[0, 0], [width, height]]).scaleExtent([min, max])
      const point = at && ([at.x, at.y] as [number, number])
      if (to !== undefined) zoomer.scaleTo(select(pane), to, point)
      else zoomer.scaleBy(select(pane), by ?? 1.2, point)
      const { x, y, k } = pane.__zoom
      return { x, y, zoom: k }
    },
  }
}

/** A diagram the rules are asked about. */
export interface Situation {
  name: string
  /** What tells it from every other, where the name does not: what is drawn on it is seeded by it. */
  scene?: string
  cards: { id: string; box: CanvasBox; first?: boolean }[]
  lines: { id: string; from: string; to: string }[]
  labels: FarLabelInput[]
  frames: CanvasBox[]
  groups: { id: string; name: string; members: string[]; parent?: string }[]
  attached?: Record<string, string>
}

const text = (value: unknown) =>
  JSON.stringify(value, (_, at) => (at instanceof Map ? [...at] : at instanceof Set ? [...at] : at)) ?? 'undefined'

/** Every rule asked of both, what differs kept with what it was asked. */
export class Rules {
  readonly counts: Counts = {}
  readonly differing: string[] = []
  readonly slowest = new Map<string, number>()
  private differ = 0

  constructor(
    private readonly core: Core,
    private readonly flow: Flowing,
    private readonly client: ClientMeasure,
  ) {}

  /** What differed, the first few in full: empty where the core is as the reference. */
  said(): string {
    return this.differ === 0 ? '' : `${this.differ} differ:\n${this.differing.join('\n')}`
  }

  same<T>(rule: string, asked: () => unknown, core: () => T, reference: () => T): T {
    counted(this.counts, rule)
    const from = performance.now()
    let ours = ''
    try {
      ours = text(core())
    } catch (error) {
      ours = `it threw ${(error as Error).message}`
    }
    this.slowest.set(rule, Math.max(this.slowest.get(rule) ?? 0, performance.now() - from))
    const answer = reference()
    const theirs = text(answer)
    if (ours !== theirs) {
      this.differ++
      if (this.differing.length < 5) this.differing.push(`${rule} of ${text(asked()).slice(0, 1500)}\n  core      ${ours.slice(0, 300)}\n  reference ${theirs.slice(0, 300)}`)
    }
    return answer
  }

  /** What stands over the canvas: nothing, a few panels, or many. */
  roomOf(random: Random, s: Situation, canvas: CanvasSize): FitRoom {
    const some = <T>(value: T, chance: number) => (random() < chance ? value : undefined)
    const boxes = s.cards.map((card) => card.box)
    const near = (px: number, by: number) => Math.round((px + (random() - 0.5) * by) * 4) / 4
    // Of a stream of their own: what the others draw stays as it was before the fit knew of names.
    const named = drawnFor(`names on frames ${canvas.width} ${s.scene ?? s.name}`)
    // Around the topmost card, its line 40 px over it, as the frame of a group is.
    const first = boxes.length > 0 && named() < 0.7 ? boxes.reduce((top, box) => (box.y < top.y ? box : top)) : undefined
    const onTop = first ? [{ x: first.x - 14, y: first.y - 40, width: first.width + 28, height: first.height + 54 }] : []
    return {
      framed: random() < 0.3,
      corner: some({ width: near(260, 200), height: near(180, 160) }, 0.4),
      minimap: some({ width: 220, height: 160 }, 0.3),
      key: some({ width: near(200, 120), height: near(160, 240) }, 0.5),
      controls: some({ width: near(180, 60), height: near(100, 40) }, 0.5),
      above: some({ width: near(200, 80), height: near(150, 60) }, canvas.width < 640 ? 0.8 : 0.2),
      said: oneOf(random, [undefined, { width: 0, height: 0 }, { width: 239, height: 48 }]),
      least: some(oneOf(random, [0.1, 0.2, 0.5, 1.2]), 0.15),
      maxZoom: some(oneOf(random, [0.4, 1, 2]), 0.2),
      top: random() < 0.3,
      focus: random() < 0.7 ? s.cards.filter((card) => card.first).map((card) => card.box) : some(boxes.filter(() => random() < 0.2), 0.5),
      frames: some(s.frames, 0.7),
      names: named() < 0.8 ? [...s.frames, ...onTop].map((frame) => ({ frame, wide: 20 + named() * 180, high: oneOf(named, [19, 26, 31.5]) })) : undefined,
    }
  }

  /** The rules of the view on one canvas, with panels over it or none. */
  onCanvas(random: Random, s: Situation, canvas: CanvasSize, panelled: boolean): void {
    const { canvas: rules } = this.core
    const cards = s.cards.map((card) => card.box)
    const room: FitRoom = panelled ? this.roomOf(random, s, canvas) : {}
    const labels = s.labels.map((label) => ({ x: label.at.x - 40, y: label.at.y - 11, width: 80, height: 22 }))
    // One the engine put far beside its line, for which the cards alone are fitted larger (#66).
    if (cards.length > 0 && random() < 0.15) labels.push({ x: cards[0]!.x - 300 - random() * 900, y: cards[0]!.y, width: 80, height: 22 })
    const beyond = [...s.frames, ...labels]
    // `viewShowing` is `placeFit` once or twice, and both are what the reference takes longest at: one of them each time.
    const drawn = oneOf(random, [undefined, true, false, false])
    const fit =
      random() < 0.4
        ? this.same('placeFit', () => ({ s: s.name, cards, canvas, room, beyond }), () => rules.placeFit(cards, canvas, room, beyond), () => placeFit(cards, canvas, room, beyond))
        : this.same(
            'viewShowing',
            () => ({ s: s.name, cards, canvas, room, frames: s.frames, labels, drawn }),
            () => rules.viewShowing({ cards, canvas, room, frames: s.frames, labels, ...(drawn !== undefined && { drawn }) }),
            () => viewShowing({ cards, canvas, room, frames: s.frames, labels, drawnAt: drawn === undefined ? undefined : () => drawn }),
          )
    counted(this.counts, fit.whole ? 'a fit of all' : 'a fit of a part')
    const limits = { min: canvas.width < 640 ? 0.1 : 0.2, max: oneOf(random, [1, 2, 0.8]) }
    const some = random() < 0.3 ? cards : cards.filter(() => random() < 0.4)
    const padding = { top: 56, bottom: oneOf(random, [80, 130, 220.5]), left: 24, right: 24 }
    const { system } = this.flow
    const nodes = some.map((b, i) => ({ id: `${i}`, position: { x: b.x, y: b.y }, width: b.width, height: b.height }))
    this.same('near', () => ({ some, canvas, padding, limits }), () => rules.near(some, canvas, padding, limits), () =>
      system.getViewportForBounds(system.getNodesBounds(nodes), canvas.width, canvas.height, limits.min, limits.max, { top: `${padding.top}px`, bottom: `${padding.bottom}px`, left: '24px', right: '24px' }),
    )

    // The camera as the fit left it, or moved and zoomed from there: a card half off the canvas, one under a panel.
    let camera: Camera = { x: fit.x, y: fit.y, zoom: fit.zoom }
    const zooming = { ...oneOf(random, [{ to: random() * 2.4 }, { by: oneOf(random, [1.2, 1 / 1.2, random() * 3]) }, {}]), ...(random() < 0.6 && { at: { x: random() * canvas.width, y: random() * canvas.height } }) }
    const zoomed = this.same('zoomed', () => ({ camera, zooming, canvas, limits }), () => rules.zoomed(camera, { ...zooming, canvas, ...limits }), () => this.flow.zoomed(camera, canvas, limits, zooming))
    if (zoomed.zoom === limits.min || zoomed.zoom === limits.max) counted(this.counts, 'zoomed to a limit')
    const by = { x: (random() - 0.5) * 400, y: (random() - 0.5) * 400 }
    // `panBy` of Vue Flow: `zoomIdentity.translate(transform + delta).scale(zoom)`.
    const panned = this.same('panned', () => ({ camera, by }), () => rules.panned(zoomed, by), () => ({ x: zoomed.x + by.x, y: zoomed.y + by.y, zoom: zoomed.zoom }))
    camera = oneOf(random, [camera, zoomed, panned])
    if (cards.length > 0) {
      const b = oneOf(random, cards)
      // `setCenter` of Vue Flow's store, as `centreOn` calls it.
      const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2]
      this.same('centred', () => ({ camera, b, canvas }), () => rules.centred(camera, b, canvas), () => ({ x: canvas.width / 2 - cx * camera.zoom, y: canvas.height / 2 - cy * camera.zoom, zoom: camera.zoom }))
    }
    const boxes = [...cards, ...s.frames]
    const corner = room.corner ?? (random() < 0.5 ? { width: 240, height: 200 } : null)
    const framed = random() < 0.3
    const seen = this.same('inSight', () => ({ boxes, camera, canvas, corner, framed }), () => rules.inSight(boxes, camera, canvas, corner, framed), () => boxes.map((b) => inSight(b, camera, canvas, corner, framed)))
    counted(this.counts, 'a box in sight', seen.filter(Boolean).length)
    counted(this.counts, 'a box out of sight', seen.filter((one) => !one).length)
    if (corner) counted(this.counts, 'a box behind the corner', boxes.filter((b) => !inSight(b, camera, canvas, corner, framed) && inSight(b, camera, canvas, null, framed)).length)
    const key = room.key ?? { width: 210, height: 260 }
    const under = this.same('underKey', () => ({ boxes, camera, canvas, key }), () => rules.underKey(boxes, camera, canvas, key), () => boxes.map((b) => underKey(b, camera, canvas, key)))
    counted(this.counts, 'a box under the key', under.filter(Boolean).length)
    const screen = this.same('onCanvas', () => ({ boxes, camera }), () => rules.onCanvas(boxes, camera), () => boxes.map((b) => onCanvas(b, camera)))
    const panels = [{ x: 0, y: canvas.height - key.height, width: key.width, height: key.height }, { x: canvas.width - 250.5, y: 8, width: 242.5, height: 190 }]
    const over = this.same('panelsOver', () => ({ panels, camera }), () => rules.panelsOver(panels, camera), () => panelsOver(panels, camera))
    const part = this.same('partShown', () => ({ camera, canvas }), () => rules.partShown(camera, canvas), () => partShown(camera, canvas))
    const nudged = { x: camera.x + oneOf(random, [0, 0.9, -1, 3]), y: camera.y + oneOf(random, [0, 0, -0.5, 1]), zoom: camera.zoom + oneOf(random, [0, 0, 0.0009, 0.002]) }
    const same = this.same('sameView', () => ({ camera, nudged }), () => rules.sameView(camera, nudged), () => sameView(camera, nudged))
    counted(this.counts, same ? 'the same view' : 'another view')
    this.same('sizes', () => camera.zoom, () => rules.sizes(camera.zoom), () => ({
      far: camera.zoom < FAR,
      farLabels: camera.zoom < FAR_LABELS,
      label: farLabelFont(camera.zoom),
      lit: litFontAt(camera.zoom),
      cardName: farNameSize(camera.zoom),
      boundaryName: farBoundaryFont(camera.zoom),
      groupName: farGroupFont(camera.zoom),
    }))
    const minimap = { cards: cards.length, cornerTaken: random() < 0.3, ownList: random() < 0.3, marks: oneOf(random, [0, 0, 2]), fits: seen.every(Boolean) }
    this.same('minimapOf', () => minimap, () => rules.minimapOf(minimap), () => minimapOf(minimap))

    this.band(random, s, canvas, camera)
    // Trying the places of the bar takes the reference long.
    if (random() < 0.5) this.bar(random, screen.slice(0, cards.length), canvas, camera, s, panels, key)
    if (s.cards.length <= 120 || random() < 0.05) this.labels(random, s, camera, over, random() < 0.5 ? part : undefined)
  }

  /** A rubber band over the canvas: from a corner of a card to one of another, or anywhere. */
  private band(random: Random, s: Situation, canvas: CanvasSize, camera: Camera): void {
    const { canvas: rules } = this.core
    const anywhere = () => ({ x: random() * canvas.width, y: random() * canvas.height })
    const atCard = () => {
      if (s.cards.length === 0 || random() < 0.4) return anywhere()
      const b = onCanvas(oneOf(random, s.cards).box, camera)
      const off = oneOf(random, [0, 0, 5, -5])
      return random() < 0.5 ? { x: b.x - off, y: b.y - off } : { x: b.x + b.width + off, y: b.y + b.height + off }
    }
    const [a, to] = [atCard(), atCard()]
    const start = { x: (a.x - camera.x) / camera.zoom, y: (a.y - camera.y) / camera.zoom }
    // `commitUserSelectionRect` of Vue Flow's Pane.
    const band = this.same('bandBox', () => ({ start, to, camera }), () => rules.bandBox(start, to, camera), () => {
      const screen = { x: start.x * camera.zoom + camera.x, y: start.y * camera.zoom + camera.y }
      return { x: to.x < screen.x ? to.x : screen.x, y: to.y < screen.y ? to.y : screen.y, width: Math.abs(to.x - screen.x), height: Math.abs(to.y - screen.y) }
    })
    const cards = s.cards.map(({ id, box }) => ({ id, ...box }))
    const nodes = new Map(cards.map((b) => [b.id, { id: b.id, measured: { width: b.width, height: b.height }, internals: { positionAbsolute: { x: b.x, y: b.y }, handleBounds: {} } }]))
    const taken = this.same('bandTakes', () => ({ cards, band, camera }), () => rules.bandTakes(cards, band, camera), () => this.flow.system.getNodesInside(nodes, band, [camera.x, camera.y, camera.zoom], false, true).map((node) => node.id))
    counted(this.counts, taken.length === 0 ? 'a band over nothing' : taken.length === cards.length ? 'a band over all' : 'a band over some')
  }

  /** The bar over a selected card, beside it and docked. */
  private bar(random: Random, screen: CanvasBox[], canvas: CanvasSize, camera: Camera, s: Situation, panels: CanvasBox[], key: CanvasSize): void {
    if (screen.length === 0) return
    const { canvas: rules } = this.core
    const at = Math.floor(random() * screen.length)
    let card = screen[at]!
    // A card far larger than the canvas, or as large as a number can say.
    const later = drawnFor(`a card far larger ${s.scene ?? s.name}`)
    if (later() < 0.08) {
      const by = oneOf(later, [40, 1e6, 1e12, 1e200])
      card = { x: card.x - later() * by * 200, y: card.y - (later() < 0.5 ? later() * by * 100 : 0), width: card.width * by, height: card.height * (later() < 0.5 ? by : 1) }
      counted(this.counts, 'a bar on a card far larger than the canvas')
    }
    const size = { width: oneOf(random, [180, 263.5, 340]), height: oneOf(random, [36, 44]) }
    const others = screen.filter((_, i) => i !== at)
    // Something small above and below the card's middle: the bar goes aside, and either side is as near.
    if (random() < 0.15) for (const y of [card.y - 40, card.y + card.height + 10]) others.push({ x: card.x + card.width / 2 - 10, y, width: 20, height: 30 })
    const labels = s.labels.map((label) => onCanvas({ x: label.at.x - 40, y: label.at.y - 11, width: 80, height: 22 }, camera))
    const own = labels.filter(() => random() < 0.3)
    const tools = random() < 0.5 ? { x: card.x + card.width - 30, y: card.y - 14, width: 44, height: 28 } : undefined
    const beside = { card, size, cards: others, labels, ...(random() < 0.7 && { own }), ...(tools && { tools }), panels: random() < 0.5 ? panels : [], room: canvas }
    const place = this.same('placeBeside', () => beside, () => rules.placeBeside(beside), () => placeBeside(beside))
    counted(this.counts, place ? 'a bar beside its card' : 'a bar with no place beside its card')
    // Docking tries every place on the canvas: not for every card.
    if (random() > 0.25) return
    const names = others.map((b) => ({ x: b.x + b.width * 0.1, y: b.y + b.height * 0.3, width: b.width * 0.8, height: b.height * 0.4 }))
    const docked = { card, size, names, ...(tools && { tools }), covers: [...others, ...labels, { x: 0, y: canvas.height - key.height, ...key }], room: canvas }
    const dock = this.same('placeDocked', () => docked, () => rules.placeDocked(docked), () => placeDocked(docked))
    counted(this.counts, dock ? 'a bar docked' : 'a bar with no place to dock')
  }

  /** The labels of lines far out, a selected card's, one pointed at. */
  private labels(random: Random, s: Situation, camera: Camera, panels: CanvasBox[], within?: CanvasBox): void {
    if (s.labels.length === 0) return
    const { canvas: rules } = this.core
    const { client } = this
    const boxes = [...s.cards.map((card) => card.box), ...s.frames]
    const [left, top] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
    const room = { x: left, y: top, width: Math.max(...boxes.map((b) => b.x + b.width)) - left, height: Math.max(...boxes.map((b) => b.y + b.height)) - top }
    const obstacles = [...s.cards.map((card) => card.box), ...(random() < 0.5 ? panels : [])]
    const zoom = random() < 0.5 ? camera.zoom : 0.25 + random() * 0.5
    const count = (what: string, placed: Placed | undefined) => {
      counted(this.counts, `a ${what} label placed`, placed?.places.size ?? 0)
      counted(this.counts, `a ${what} label waiting`, placed?.waiting.size ?? 0)
    }
    // One of a line without a route waits.
    const loose = drawnFor(`a loose label ${camera.zoom} ${s.scene ?? s.name}`)() < 0.05 ? [{ id: 'loose', text: 'Uses', route: [], at: s.labels[0]!.at }] : []
    const own = { labels: [...s.labels, ...loose], obstacles, room, font: farLabelFont(zoom), ...(within && { within }) }
    const far = this.same('farLabels', () => own, () => rules.farLabels(own, client), () => farLabels(own))
    count('far', far)
    const lit = { ...own, labels: s.labels.filter(() => random() < 0.4), font: Math.max(14, litFontAt(zoom)) }
    const litten = this.same('litLabels', () => lit, () => rules.litLabels(lit, client), () => litLabels(lit))
    count('lit', litten)
    if (far) {
      const [a, b] = [{ font: own.font, places: far.places }, { font: lit.font, places: litten.places }]
      const stay = this.same<ReadonlyMap<string, FarLabel>>('outOfTheWay', () => ({ a, b }), () => rules.outOfTheWay(a, b, client), () => outOfTheWay(a, b))
      counted(this.counts, 'a label out of the way', far.places.size - stay.size)
    }
    const label = oneOf(random, s.labels)
    const taken = [...litten.places.values()].map((place) => {
      const asked = { place, font: lit.font }
      return this.same('boxOfPlace', () => asked, () => rules.boxOfPlace(place, lit.font, client), () => boxOfPlace(place, lit.font))
    })
    const pointed = { label, ...(random() < 0.8 && { lines: s.labels }), obstacles, room, font: lit.font, ...(random() < 0.8 && { taken }), ...(within && { within }) }
    const place = this.same('pointedLabel', () => pointed, () => rules.pointedLabel(pointed, client), () => pointedLabel(pointed))
    counted(this.counts, place ? 'a pointed label placed' : 'a pointed label with no room')
    for (const { text: words } of s.labels.slice(0, 5)) this.same('shortLabel', () => words, () => rules.shortLabel(words), () => shortLabel(words))
  }

  /** The rules on the cards of a diagram, whatever the canvas. */
  onCards(random: Random, s: Situation): void {
    const { canvas: rules } = this.core
    const boxed = s.cards.map(({ id, box }) => ({ id, box }))
    for (let i = 0; i < Math.min(4, boxed.length); i++) {
      const from = oneOf(random, boxed)
      for (const direction of ['left', 'right', 'up', 'down'] as const) {
        const next = this.same('nearestThatWay', () => ({ from, boxed, direction }), () => rules.nearestThatWay(from.box, boxed, direction)?.id ?? null, () => nearestThatWay(from.box, boxed, direction)?.id ?? null)
        counted(this.counts, next === null ? 'no card that way' : 'a card that way')
      }
    }
    const current = random() < 0.4 ? undefined : random() < 0.3 ? 'gone' : boxed[Math.floor(random() * boxed.length)]?.id
    this.same('rovingCard', () => ({ boxed, current }), () => rules.rovingCard(boxed, current), () => rovingCards(pageOf(boxed), current))
    const pageOrder = boxed.slice(0, 40).map((card) => card.box)
    const at = random() < 0.2 ? -1 : Math.floor(random() * pageOrder.length)
    const key = oneOf(random, ['Home', 'End', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Enter'])
    // Buttons in rows, and any boxes at all.
    const buttons = random() < 0.5 ? pageOrder : pageOrder.map((_, i) => ({ x: Math.floor(random() * 6) * 40, y: Math.floor(i / 5) * 40 + Math.floor(random() * 3) * 4, width: 36, height: 28 }))
    if (inOrder(buttons)) {
      this.same('alongToolbar', () => ({ buttons, at, key }), () => rules.alongToolbar(buttons, at, key), () => {
        const bar = barOf(buttons)
        const to = alongToolbar(bar.element, bar.buttons[at] ?? null, key)
        return { order: toolbarButtons(bar.element).map((button) => bar.buttons.indexOf(button)), ...(to && { to: bar.buttons.indexOf(to) }) }
      })
    } else {
      // Which order the reference has then is its browser's: V8 14 sorts five buttons in another way than V8 13. All are in it once.
      this.same('buttons in no clear order', () => buttons, () => rules.alongToolbar(buttons, at, key).order.sort((a, b) => a - b), () => buttons.map((_, i) => i))
    }

    const ids = s.cards.map((card) => card.id)
    const selected = ids.filter(() => random() < oneOf(random, [0, 0.1, 0.5]))
    if (selected.length === 0 && ids.length > 0 && random() < 0.7) selected.push(oneOf(random, ids))
    const played = s.lines.length > 0 && random() < 0.15 ? oneOf(random, s.lines) : undefined
    const asked = { cards: ids, selected, lines: s.lines, ...(s.attached && { attached: s.attached }), ...(played && { played }) }
    const focus = this.same('focusOf', () => asked, () => rules.focusOf(asked), () => focusOf(asked) as ReturnType<typeof rules.focusOf>)
    counted(this.counts, played ? 'a step played' : focus.flowing.size > 0 ? 'a selection that fades' : 'a selection that fades nothing')
    const acted = ids.map((id) => ({ id, ...(random() < 0.4 && { selected: random() < 0.9 }), ...(random() < 0.7 && { leavable: random() < 0.8 }), ...(random() < 0.3 && { draggable: random() < 0.5 }) }))
    const on = ids.length > 0 && random() < 0.95 ? oneOf(random, ids) : 'gone'
    this.same('leavingWith', () => ({ acted, on }), () => rules.leavingWith(acted, on), () => leavingWith(acted, on))
    this.same('movingWith', () => ({ acted, on }), () => rules.movingWith(acted, on), () => movingWith(acted, on))

    // `selectGroup` of DiagramEditor.vue (J79).
    const group = random() < 0.1 ? 'gone' : (s.groups[Math.floor(random() * s.groups.length)]?.id ?? 'gone')
    const besides = random() < 0.5
    this.same('groupTakes', () => ({ groups: s.groups, group, selected, besides }), () => rules.groupTakes(s.groups, group, selected, besides), () => {
      if (!s.groups.some((one) => one.id === group)) return selected
      const cards = cardsWithin(s.groups, group)
      return besides ? [...new Set([...selected, ...cards])] : cards
    })
    // `handleNodeClick` of Vue Flow: a card pressed again with the key held leaves the selection.
    const several = random() < 0.5
    this.same('pressed', () => ({ selected, on, several }), () => rules.pressed(selected, on, several), () => {
      if (!selected.includes(on)) return several ? [...selected, on] : [on]
      return several ? selected.filter((id) => id !== on) : selected
    })
  }
}

const rectOf = (b: CanvasBox) => ({ x: b.x, y: b.y, left: b.x, top: b.y, width: b.width, height: b.height })

/** Cards of a page, as far as `rovingCards` asks for them. */
function pageOf(cards: readonly { id: string; box: CanvasBox }[]): Element {
  const elements = cards.map(({ id, box }) => ({ dataset: { id }, getBoundingClientRect: () => rectOf(box), getAttribute: () => null, setAttribute: () => {}, querySelectorAll: () => [] }))
  return { querySelectorAll: () => elements } as unknown as Element
}

/** Whether "before, in the same row or in one above" (`toolbarButtons`) puts these in one order: it need not where rows overlap. */
function inOrder(boxes: readonly CanvasBox[]): boolean {
  const before = boxes.map((a) => boxes.map((b) => (Math.abs(a.y - b.y) > Math.min(a.height, b.height) / 2 ? a.y - b.y : a.x - b.x) <= 0))
  return before.every((ofA, a) => ofA.every((aB, b) => !aB || before[b]!.every((bC, c) => !bC || before[a]![c]!)))
}

/** Buttons of a toolbar, as far as `alongToolbar` asks for them. */
function barOf(boxes: readonly CanvasBox[]): { element: Element; buttons: HTMLElement[] } {
  const buttons = boxes.map((box) => {
    const button = { getClientRects: () => [box], getBoundingClientRect: () => rectOf(box), contains: (one: unknown) => one === button }
    return button as unknown as HTMLElement
  })
  return { element: { querySelectorAll: () => buttons } as unknown as Element, buttons }
}

/** The numbers beside the rules: what a phone's bottom keeps, by the width of the canvas. */
export const bottomOf = (width: number) => ({ toolbar: toolbarRoom(width), covered: coveredStrip(width) })
export { apart }

const WORDS = ['Reads rides from [SQL]', 'Uses', 'Sends e-mail to customers using [SMTP, TLS 1.3]', 'Places orders [HTTPS]', 'a', 'Books [ ]', '[only this]', '注文を送る [HTTPS]', 'Pays ☕ with', ' padded ']

/** A diagram nobody drew: cards in a grid, in a heap, in a row or a column, all in one place, far apart or below zero. */
export function randomSituation(random: Random, name: string, many = 0, shape = oneOf(random, SHAPES)): Situation {
  const most = oneOf(random, [1, 2, 5, 12, 30])
  const count = many || (shape === 'none' ? 0 : 1 + Math.floor(random() * most))
  const across = Math.max(1, Math.ceil(Math.sqrt(count)))
  const gap = oneOf(random, [20, 90, 240])
  const away = oneOf(random, [0, 0, -3000.5, 12_345.25])
  const cards = Array.from({ length: count }, (_, i) => {
    const size = random() < 0.7 ? { width: 220, height: 120 } : { width: 30 + Math.floor(random() * 400), height: 20 + random() * 300 }
    const at = {
      grid: () => ({ x: (i % across) * (220 + gap), y: Math.floor(i / across) * (120 + gap) }),
      heap: () => ({ x: random() * 900, y: random() * 700 }),
      row: () => ({ x: i * (220 + gap), y: random() < 0.8 ? 0 : 30 }),
      column: () => ({ x: random() < 0.8 ? 0 : 60, y: i * (120 + gap) }),
      one: () => ({ x: 40, y: 40 }),
      apart: () => ({ x: (random() - 0.5) * 20_000, y: (random() - 0.5) * 20_000 }),
      none: () => ({ x: 0, y: 0 }),
    }[shape]()
    return { id: `card ${i}`, box: { x: at.x + away, y: at.y + away, ...size }, ...(random() < 0.25 && { first: true }) }
  })
  const lines = Array.from({ length: count < 2 ? 0 : Math.floor(random() * count * 1.5) }, (_, i) => ({ id: `line ${i}`, from: oneOf(random, cards).id, to: oneOf(random, cards).id }))
  const boxOf = (id: string) => cards.find((card) => card.id === id)!.box
  const labels = lines.flatMap((line): FarLabelInput[] => (random() < 0.8 ? [labelBetween(random, line.id, boxOf(line.from), boxOf(line.to))] : []))
  const groups = Array.from({ length: Math.floor(random() * 4) }, (_, i) => ({
    id: `group ${i}`,
    name: `Group ${i}`,
    members: cards.filter(() => random() < 0.3).map((card) => card.id),
    ...(i > 0 && random() < 0.6 && { parent: `group ${Math.floor(random() * i)}` }),
  }))
  const frames = random() < 0.5 || count === 0 ? [] : [frameRound(cards.filter((_, i) => i % 2 === 0).map((card) => card.box))]
  const attached = count > 1 && random() < 0.3 ? { [cards[0]!.id]: cards[1]!.id } : undefined
  return { name, cards, lines, labels, frames, groups, ...(attached && { attached }) }
}
const SHAPES = ['none', 'grid', 'heap', 'row', 'column', 'one', 'apart'] as const

const frameRound = (boxes: readonly CanvasBox[]): CanvasBox => {
  const [x, y] = [Math.min(...boxes.map((b) => b.x)) - 40, Math.min(...boxes.map((b) => b.y)) - 72]
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) + 40 - x, height: Math.max(...boxes.map((b) => b.y + b.height)) + 40 - y }
}

/** The label of a line that runs with one bend between two cards, about its middle. */
export function labelBetween(random: Random, id: string, from: CanvasBox, to: CanvasBox): FarLabelInput {
  const [a, b] = [{ x: from.x + from.width, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  const bend = (a.x + b.x) / 2
  const route = random() < 0.1 ? [a, a] : a.y === b.y ? [a, b] : [a, { x: bend, y: a.y }, { x: bend, y: b.y }, b]
  const off = oneOf(random, [0, 14, -30])
  return { id, text: oneOf(random, WORDS), route, at: { x: bend + off, y: (a.y + b.y) / 2 + off }, ...(random() < 0.2 && { keepOff: [from] }) }
}
