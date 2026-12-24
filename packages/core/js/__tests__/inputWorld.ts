// What the checks of the canvas's input rules share (#119): every rule on what a person does with
// a wheel, a finger, a key, and on where what then opens is put, asked of the core beside the
// reference's own: apps/web `components/canvas/` floating.ts, formPlace.ts, cardPlace.ts,
// clearOfForm.ts, barPlace.ts, cameraMarks.ts and keys.ts, and for the wheel and the fingers the
// zoom and the minimap of Vue Flow (`@xyflow/system`) as they run in a page, on events of a page without a browser.
import { createRequire } from 'node:module'
import { vi } from 'vitest'
import { barTakesRow, placeBar, placeInRow, toolbarLeft } from '../../../../apps/web/src/components/canvas/barPlace'
import type { BarAsked } from '../../../../apps/web/src/components/canvas/barPlace'
import { onCanvas } from '../../../../apps/web/src/components/canvas/camera'
import { MARK_KEYS_IDLE, MARK_WORDS, markAt, markKey, marksOf } from '../../../../apps/web/src/components/canvas/cameraMarks'
import { placeInSight } from '../../../../apps/web/src/components/canvas/cardPlace'
import { liftClearOf } from '../../../../apps/web/src/components/canvas/clearOfForm'
import { isOutOf, mayEndOn } from '../../../../apps/web/src/components/canvas/connect'
import { FLOATS, placeFloating, placeRing } from '../../../../apps/web/src/components/canvas/floating'
import type { Floating } from '../../../../apps/web/src/components/canvas/floating'
import { SMALLEST, leastSize } from '../../../../apps/web/src/components/canvas/cardResize'
import { cardFormRoom, placeForm, placeLineForm, toolsBelow } from '../../../../apps/web/src/components/canvas/formPlace'
import { minimapDragged as dragged, minimapScale as scaleInPage, touched, wheeled } from '../../../../apps/web/src/components/canvas/gesture'
import type { Hand } from '../../../../apps/web/src/components/canvas/gesture'
import { keyInBar, keyOnCard, keyOnLine, keyPressed, lineToEnter } from '../../../../apps/web/src/components/canvas/keys'
import { drawnFor } from './byName'
import { Rules, oneOf, seeded } from './canvasWorld'
import type { Flowing, Random, Situation } from './canvasWorld'
import { counted } from './sideBySide'
import type { Camera, CanvasBox, CanvasHand, CanvasPoint, CanvasSize, ClientMeasure, Core, Finger, KeyBefore, KeyWhere, MarkKeys, MarkPressed, PressedKey, ResizeGrip, WheelTurn } from '../index'

type Limits = { min: number; max: number }
interface PanZoom {
  update(o: object): void
  getViewport(): Camera
  syncViewport(camera: Camera): void
  setScaleExtent(extent: [number, number]): void
}
interface System {
  XYPanZoom(o: object): PanZoom
  XYMinimap(o: object): { update(o: object): void }
  XYResizer(o: object): { update(o: object): void }
  XYDrag(o: object): { update(o: object): void; destroy(): void }
  XYHandle: { onPointerDown(event: object, o: object): void }
  calcAutoPan(at: CanvasPoint, canvas: CanvasSize): [number, number]
  getNodesBounds(nodes: readonly object[]): CanvasBox
  getBoundsOfRects(a: CanvasBox, b: CanvasBox): CanvasBox
}
interface Page {
  Element: typeof Element
  SVGElement: typeof SVGElement
  MouseEvent: typeof Event
  WheelEvent: typeof Event
  TouchEvent: typeof Event
  document: Document
  dispatchEvent(event: Event): boolean
  addEventListener(type: 'error', then: (event: { error: Error }) => void): void
}

const { JSDOM } = createRequire(new URL('../../../../apps/web/package.json', import.meta.url))('jsdom') as { JSDOM: new (html: string) => { window: Page } }
const page = new JSDOM('<body></body>').window
const browser = { userAgent: 'X11; Linux', maxTouchPoints: 5 }
// What a listener of the page throws stops nothing there: here it is a fault of the check.
let broken: Error | undefined
page.addEventListener('error', ({ error }) => void (broken ??= error))
// After a drag Vue Flow waits on the window for the click that ends it, and gives up by a timer. Tests
// that never let a timer run would pile these up by the thousand, and each new one is compared with all
// before it. No test clicks.
const listens = page.addEventListener.bind(page) as (type: string, ...rest: unknown[]) => void
page.addEventListener = (type: string, ...rest: unknown[]) => void (type === 'click' || listens(type, ...rest))
vi.stubGlobal('navigator', browser)
vi.stubGlobal('cancelAnimationFrame', () => {})
for (const kind of ['Element', 'SVGElement', 'MouseEvent', 'WheelEvent', 'TouchEvent'] as const) vi.stubGlobal(kind, page[kind])

/** An event of the page with these fields, as far as the zoom reads them. */
const happened = (kind: 'MouseEvent' | 'WheelEvent' | 'TouchEvent', type: string, fields: object): Event => {
  const event = new page[kind](type, { bubbles: true, cancelable: true })
  for (const [name, value] of Object.entries(fields)) Object.defineProperty(event, name, { value })
  return event
}
const EVERYWHERE = [[-Infinity, -Infinity], [Infinity, Infinity]]

/** `viewScale` of Vue Flow's MiniMap.vue. */
function minimapScale(system: System, cards: readonly CanvasBox[], { x, y, zoom }: Camera, canvas: CanvasSize, map: CanvasSize): number {
  const seen = { x: -x / zoom, y: -y / zoom, width: canvas.width / zoom, height: canvas.height / zoom }
  const all = cards.length > 0 ? system.getBoundsOfRects(system.getNodesBounds(cards.map((b, i) => ({ id: `${i}`, position: { x: b.x, y: b.y }, width: b.width, height: b.height }))), seen) : seen
  return Math.max(all.width / map.width, all.height / map.height)
}

/** The canvas of Vue Flow with the props the web's canvas gave it, at this camera. */
export class Pane {
  private readonly element: HTMLElement
  private readonly zoom: PanZoom
  private fingers: readonly Finger[] = []

  constructor(
    private readonly system: System,
    camera: Camera,
    canvas: CanvasSize,
    { min, max }: Limits,
    zoomKey = false,
  ) {
    this.element = page.document.body.appendChild(page.document.createElement('div'))
    this.element.getBoundingClientRect = () => ({ left: 0, top: 0, x: 0, y: 0, ...canvas }) as DOMRect
    this.zoom = system.XYPanZoom({ domNode: this.element, minZoom: min, maxZoom: max, translateExtent: EVERYWHERE, viewport: camera, onDraggingChange: () => {} })
    this.zoom.update({
      panOnScroll: true,
      panOnScrollMode: 'free',
      panOnScrollSpeed: 0.5,
      zoomOnPinch: true,
      zoomOnScroll: false,
      zoomOnDoubleClick: false,
      panOnDrag: true,
      paneDragThreshold: 1,
      preventScrolling: true,
      zoomActivationKeyPressed: zoomKey,
      userSelectionActive: false,
      connectionInProgress: false,
      noWheelClassName: 'nowheel',
      noPanClassName: 'nopan',
      lib: 'vue',
      onTransformChange: () => {},
    })
    this.set(camera)
  }

  /** Moved by something else: a button, a fit. */
  set(camera: Camera, limits?: Limits): void {
    if (limits) this.zoom.setScaleExtent([limits.min, limits.max])
    this.zoom.syncViewport(camera)
  }

  camera(): Camera {
    if (broken) throw broken
    const { x, y, zoom } = this.zoom.getViewport()
    return { x, y, zoom }
  }

  wheel({ at, x, y, mode = 0, ctrl = false, shift = false, mac = false, minimap = false }: WheelTurn, canvas: CanvasSize): Camera {
    browser.userAgent = mac ? 'Macintosh; Mac OS X' : 'X11; Linux'
    const event = happened('WheelEvent', 'wheel', { clientX: at.x, clientY: at.y, deltaX: x, deltaY: y, deltaMode: mode, ctrlKey: ctrl, shiftKey: shift, button: 0 })
    if (!minimap) this.element.dispatchEvent(event)
    else {
      const map = page.document.body.appendChild(page.document.createElement('div'))
      const transform = () => [this.camera().x, this.camera().y, this.camera().zoom]
      this.system.XYMinimap({ domNode: map, panZoom: this.zoom, getTransform: transform, getViewScale: () => 1 }).update({ translateExtent: EVERYWHERE, ...canvas })
      map.dispatchEvent(event)
      map.remove()
    }
    return this.camera()
  }

  /** Fingers down, moved or lifted: `fingers` all that are on the canvas now. */
  touch(what: 'down' | 'move' | 'up', fingers: readonly Finger[]): Camera {
    const of = (finger: Finger) => ({ identifier: finger.id, clientX: finger.x, clientY: finger.y })
    const before = this.fingers
    const was = (id: number) => before.find((one) => one.id === id)
    const changed = {
      down: () => fingers.filter((one) => !was(one.id)),
      move: () => fingers.filter((one) => was(one.id)?.x !== one.x || was(one.id)?.y !== one.y),
      up: () => before.filter((one) => !fingers.some(({ id }) => id === one.id)),
    }[what]()
    this.fingers = fingers
    this.element.dispatchEvent(happened('TouchEvent', { down: 'touchstart', move: 'touchmove', up: 'touchend' }[what], { touches: fingers.map(of), changedTouches: changed.map(of), ctrlKey: false }))
    return this.camera()
  }

  /** The mouse with its button down. */
  mouse(what: 'down' | 'move' | 'up', { x, y }: CanvasPoint): Camera {
    const event = happened('MouseEvent', `mouse${what}`, { clientX: x, clientY: y, button: 0, ctrlKey: false, view: page })
    if (what === 'down') this.element.dispatchEvent(event)
    else page.dispatchEvent(event)
    return this.camera()
  }

  /** A press on the minimap dragged by these steps, `map` large on the screen: the camera after each. */
  dragMinimap(cards: readonly CanvasBox[], map: CanvasSize, canvas: CanvasSize, steps: readonly CanvasPoint[]): Camera[] {
    const { system } = this
    const element = page.document.body.appendChild(page.document.createElement('div'))
    const transform = () => [this.camera().x, this.camera().y, this.camera().zoom]
    const scale = () => minimapScale(system, cards, this.camera(), canvas, map)
    system.XYMinimap({ domNode: element, panZoom: this.zoom, getTransform: transform, getViewScale: scale }).update({ translateExtent: EVERYWHERE, ...canvas })
    let at = { x: 0, y: 0 }
    const mouse = (type: string) => happened('MouseEvent', type, { clientX: at.x, clientY: at.y, button: 0, ctrlKey: false, view: page })
    element.dispatchEvent(mouse('mousedown'))
    const after = steps.map((by) => {
      at = { x: at.x + by.x, y: at.y + by.y }
      page.dispatchEvent(mouse('mousemove'))
      return this.camera()
    })
    page.dispatchEvent(mouse('mouseup'))
    element.remove()
    return after
  }

  close(): void {
    this.element.remove()
  }
}

/** A handle of Vue Flow's to resize a card by, as the web's cards had one: held at `from`, px of the diagram. */
export class Handle {
  private readonly element = page.document.body.appendChild(page.document.createElement('div'))
  private shown: CanvasBox

  constructor(flow: Flowing, was: CanvasBox, grip: ResizeGrip, from: CanvasPoint, takes: (now: CanvasSize, to: CanvasSize) => boolean) {
    this.shown = was
    const node = { measured: { width: was.width, height: was.height }, internals: { positionAbsolute: { x: was.x, y: was.y } } }
    const store = { nodeLookup: new Map([['card', node]]), transform: [0, 0, 1], snapGrid: [20, 20], snapToGrid: true, nodeOrigin: [0, 0], paneDomNode: null }
    const least = leastSize(was)
    const system = flow.system as unknown as System
    system.XYResizer({ domNode: this.element, nodeId: 'card', getStoreItems: () => store, onChange: (change: Partial<CanvasBox>) => void (this.shown = { ...this.shown, ...change }) }).update({
      controlPosition: grip,
      boundaries: { minWidth: least.width, minHeight: least.height, maxWidth: Number.MAX_VALUE, maxHeight: Number.MAX_VALUE },
      keepAspectRatio: false,
      shouldResize: (_: unknown, to: CanvasBox) => takes(this.shown, to),
    })
    this.element.dispatchEvent(this.mouse('mousedown', from))
  }

  private mouse(type: string, { x, y }: CanvasPoint): Event {
    return happened('MouseEvent', type, { clientX: x, clientY: y, button: 0, ctrlKey: false, view: page })
  }

  /** The pointer goes to a point: the box the card is shown with then. */
  to(at: CanvasPoint): CanvasBox {
    page.dispatchEvent(this.mouse('mousemove', at))
    if (broken) throw broken
    const { x, y, width, height } = this.shown
    return { x, y, width, height }
  }

  letGo(at: CanvasPoint): void {
    page.dispatchEvent(this.mouse('mouseup', at))
    this.element.remove()
  }
}
type Dragged = Map<string, { id: string; position: CanvasPoint }>
/** Cards of Vue Flow's dragged with the mouse, with the props the web's canvas gave it: `card` the one the pointer took, `from` where it was as the drag began, px of the diagram. */
export class Dragger {
  private readonly element = page.document.body.appendChild(page.document.createElement('div'))
  private readonly drag: { destroy(): void }
  private dragged: Dragged = new Map()

  constructor(flow: Flowing, cards: readonly { id: string; box: CanvasBox; selected: boolean; draggable?: boolean }[], card: string, from: CanvasPoint) {
    const nodes = cards.map(({ id, box: { x, y, width, height }, selected, draggable }) => {
      const position = { x, y }
      return [id, { id, position, selected, draggable, measured: { width, height }, internals: { positionAbsolute: position, userNode: { id, position } } }] as const
    })
    const store = {
      nodeLookup: new Map(nodes),
      transform: [0, 0, 1],
      nodeExtent: EVERYWHERE,
      snapGrid: [20, 20],
      snapToGrid: true,
      nodeOrigin: [0, 0],
      nodesDraggable: true,
      nodeDragThreshold: 1,
      selectNodesOnDrag: true,
      multiSelectionActive: false,
      autoPanOnNodeDrag: false,
      domNode: null,
      unselectNodesAndEdges: () => {},
      updateNodePositions: () => {},
    }
    const drag = (flow.system as unknown as System).XYDrag({ getStoreItems: () => store, onDragStart: (_: unknown, dragged: Dragged) => void (this.dragged = dragged) })
    drag.update({ nodeId: card, domNode: this.element, isSelectable: true })
    this.drag = drag
    this.mouse('mousedown', { x: from.x - 30, y: from.y })
    this.to(from)
  }

  private mouse(type: string, { x, y }: CanvasPoint): void {
    this.element.dispatchEvent(happened('MouseEvent', type, { clientX: x, clientY: y, button: 0, ctrlKey: false, view: page }))
    if (broken) throw broken
  }

  /** The pointer goes to a point: the cards that go along and where it has them, in Vue Flow's order. */
  to(at: CanvasPoint): { id: string; at: CanvasPoint }[] {
    this.mouse('mousemove', at)
    return [...this.dragged.values()].map(({ id, position: { x, y } }) => ({ id, at: { x, y } }))
  }

  letGo(at: CanvasPoint): void {
    this.mouse('mouseup', at)
    this.drag.destroy()
    this.element.remove()
  }
}

interface HandleOf {
  nodeId: string
  type: 'source' | 'target'
}
/** What Vue Flow says of a line being drawn. */
interface Drawing {
  isValid: boolean | null
  to: CanvasPoint
  toHandle: HandleOf | null
}
/**
 * A line drawn from a card's handle with the mouse, with the handles a card of the web had: one to
 * draw from in the middle of its right side, and one as large as the card that takes a line's end. `over`: a
 * note or a port, which lies over every card. Px of the diagram.
 */
export class LineHand {
  /** Out of the card it began on, which then takes the line as any other (J105). */
  left = false
  private now: Drawing | undefined
  private made: { source: string; target: string } | undefined
  private readonly listens = new Map<string, (event: object) => void>()

  constructor(flow: Flowing, private readonly cards: readonly { id: string; box: CanvasBox; over: boolean }[], from: string) {
    const nodes = cards.map(({ id, box: { x, y, width, height } }) => {
      const handle = { id: null, nodeId: id }
      const source = [{ ...handle, type: 'source', position: 'right', x: width - 8, y: height / 2 - 8, width: 16, height: 16 }]
      const target = [{ ...handle, type: 'target', position: 'left', x: 0, y: 0, width, height }]
      return [id, { id, measured: { width, height }, internals: { positionAbsolute: { x, y }, handleBounds: { source, target } } }] as const
    })
    const own = cards.find((card) => card.id === from)!.box
    const host = {
      addEventListener: (type: string, then: (event: object) => void) => void this.listens.set(type, then),
      removeEventListener: (type: string) => void this.listens.delete(type),
      // `takesDrop`: until the line has left it, its own card takes none, nor does what lies under that.
      elementFromPoint: (x: number, y: number) => {
        const on = this.cards.filter(({ box }) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
        const top = on.filter((card) => card.over).at(-1) ?? on.at(-1)
        return top && mayEndOn(from, top.id, this.left) ? element({ nodeId: top.id, type: 'target' }) : null
      },
      querySelector: (selector: string) => {
        const [, nodeId, type] = /data-id="flow-(.*)-null-(source|target)"/s.exec(selector)!
        return element({ nodeId: nodeId!, type: type as HandleOf['type'] })
      },
    }
    const element = ({ nodeId, type }: HandleOf) => ({
      classList: { contains: (name: string) => ['vue-flow__handle', type, 'connectable', 'connectableend'].includes(name) },
      getAttribute: (name: string) => (name === 'data-nodeid' ? nodeId : null),
    })
    const start = { clientX: own.x + own.width, clientY: own.y + own.height / 2 }
    ;(flow.system as unknown as System).XYHandle.onPointerDown(
      happened('MouseEvent', 'mousedown', { ...start, target: { getRootNode: () => host } }),
      {
        connectionMode: 'strict',
        connectionRadius: 20,
        handleId: null,
        nodeId: from,
        isTarget: false,
        domNode: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
        handleDomNode: element({ nodeId: from, type: 'source' }),
        nodeLookup: new Map(nodes),
        lib: 'vue',
        flowId: 'flow',
        autoPanOnConnect: false,
        getTransform: () => [0, 0, 1],
        getFromHandle: () => ({}),
        isValidConnection: ({ source, target }: { source: string; target: string }) => mayEndOn(source, target, this.left),
        updateConnection: (now: Drawing) => {
          this.now = now
          if (isOutOf(own, now.to)) this.left = true
        },
        cancelConnection: () => {},
        onConnect: (made: { source: string; target: string }) => void (this.made = made),
      },
    )
  }

  /** The hand goes to a point, more than a px from the handle at first: where the line ends then, and the card that takes it. */
  to({ x, y }: CanvasPoint): { to: CanvasPoint; over?: string } {
    this.listens.get('mousemove')!(happened('MouseEvent', 'mousemove', { clientX: x, clientY: y }))
    const { isValid, to, toHandle } = this.now!
    return { to, ...(isValid && toHandle && { over: toHandle.nodeId }) }
  }

  /** Let go where it is: the ends of the line, or none. */
  letGo(): { source: string; target: string } | undefined {
    this.listens.get('mouseup')!(happened('MouseEvent', 'mouseup', {}))
    return this.made
  }
}

export const GRIPS: readonly ResizeGrip[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'top', 'right', 'bottom', 'left']
/** Where the pointer goes with a handle: a little, a good way, back. */
export function pullsOf(random: Random, from: CanvasPoint): CanvasPoint[] {
  return Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
    const by = oneOf(random, [12, 60, 60, 260])
    return { x: from.x + (random() - 0.5) * 2 * by, y: from.y + (random() - 0.5) * 2 * by }
  })
}
export const paneOf = (flow: Flowing, camera: Camera, canvas: CanvasSize, limits: Limits, zoomKey?: boolean): Pane => new Pane(flow.system as unknown as System, camera, canvas, limits, zoomKey)

/**
 * Whether two cameras after a turn of the wheel are one but for the last bit of the zoom: two to
 * the power of a turn is each engine's own there (V8 rounds 45 of 60,000 the other way than exact
 * arithmetic does, the core others), and the web's differs by it from browser to browser. A bit
 * is at most 2.2e-16 of the power, and the zoom times it is rounded once more in each, by 1.1e-16.
 */
export function sameButForPower(a: Camera, b: Camera): boolean {
  const near = (p: number, q: number, by: number) => Math.abs(p - q) <= by * Math.max(1, Math.abs(p))
  return a.zoom !== b.zoom && Math.abs(a.zoom - b.zoom) <= 4.5e-16 * a.zoom && near(a.x, b.x, 1e-9) && near(a.y, b.y, 1e-9)
}

/** Turns whose zoom differs in that bit: few, or something else is wrong. */
export const POWER = 'a power rounded the other way'

/** Whether the two fingers that pinch, the first two, lie in exactly one point. */
const inOnePoint = ([a, b]: readonly Finger[]) => a !== undefined && b !== undefined && a.x === b.x && a.y === b.y

/** What fingers do next: one more goes down, on another one at times, some move, a pinch, some lift. */
export function nextTouch(random: Random, fingers: readonly Finger[], canvas: CanvasSize, free: number): { what: 'down' | 'move' | 'up'; fingers: Finger[] } {
  const roll = random()
  const anywhere = () => ({ x: random() * canvas.width, y: random() * canvas.height })
  if (fingers.length === 0 || (roll < 0.2 && fingers.length < 4)) {
    const on = fingers[0]
    const more = Array.from({ length: random() < 0.2 ? 2 : 1 }, (_, i) => ({ id: free + i, ...(on && random() < 0.2 ? { x: on.x, y: on.y } : anywhere()) }))
    return { what: 'down', fingers: random() < 0.85 ? [...fingers, ...more] : [...more, ...fingers] }
  }
  if (roll < 0.35) return { what: 'up', fingers: random() < 0.3 ? [] : fingers.filter((_, i) => i !== Math.floor(random() * fingers.length)) }
  // By a hair at first: that is a tap, not a drag.
  const by = oneOf(random, [0.4, 0.4, 1, 20, 300])
  if (inOnePoint(fingers) && random() < 0.6) {
    const [dx, dy] = [(random() - 0.5) * 2 * by, (random() - 0.5) * 2 * by]
    return { what: 'move', fingers: fingers.map((one) => ({ id: one.id, x: one.x + dx, y: one.y + dy })) }
  }
  return { what: 'move', fingers: fingers.map((one) => (random() < 0.25 ? one : { id: one.id, x: one.x + (random() - 0.5) * 2 * by, y: one.y + (random() - 0.5) * 2 * by })) }
}

/** A turn of the wheel, or two fingers on a trackpad. */
export function turnOf(random: Random, canvas: CanvasSize): WheelTurn {
  const some = (chance: number) => random() < chance
  const mode = oneOf(random, [undefined, 0, 0, 1, 2])
  const step = mode === undefined || mode === 0 ? oneOf(random, [1, 40, 120, 900]) : 3
  const delta = () => oneOf(random, [0, step, -step, (random() - 0.5) * 2 * step])
  return {
    at: { x: random() * canvas.width, y: random() * canvas.height },
    x: delta(),
    y: delta(),
    ...(mode !== undefined && { mode }),
    ...(some(0.4) && { ctrl: some(0.95) }),
    ...(some(0.3) && { shift: some(0.9) }),
    ...(some(0.3) && { zoomKey: some(0.9) }),
    ...(some(0.4) && { mac: some(0.9) }),
    ...(some(0.15) && { minimap: true }),
  }
}

const KEYS = ['Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'A', 'c', 'C', 'd', 'D', 'g', 'G', 'k', 'K', 'n', 'N', 'y', 'Y', 'z', 'Z', '/', 'm', '1', ' ', 'é', '🙂', 'Shift', 'F5', 'İ']
export function pressedOf(random: Random): PressedKey {
  const held = (chance: number) => random() < chance
  return { key: oneOf(random, KEYS), ...(held(0.3) && { mod: held(0.8) }), ...(held(0.2) && { alt: held(0.8) }), ...(held(0.3) && { shift: held(0.8) }) }
}
/** What only the client knows of where the keyboard is and what is open. */
export function openOf(random: Random) {
  const some = (chance: number) => random() < chance
  return {
    where: { ...(some(0.4) && { nowhere: true }), ...(some(0.08) && { field: true }), ...(some(0.05) && { modal: true }), ...(some(0.1) && { dialog: true }) },
    open: {
      ...(some(0.05) && { picking: true }),
      ...(some(0.1) && { typedAhead: true }),
      ...(some(0.05) && { icons: true }),
      ...(some(0.12) && { playing: Math.floor(random() * 5) }),
      ...(some(0.15) && { form: oneOf(random, ['label', 'card', 'adding'] as const) }),
      ...(some(0.15) && { corner: true }),
      ...(some(0.8) && { comments: some(0.9) }),
      ...(some(0.1) && { past: true }),
      ...(some(0.05) && { commenting: true }),
      ...(some(0.15) && { arranging: true }),
    },
  }
}

/** The rules on what a person does, each asked of both. */
export class InputRules extends Rules {
  constructor(
    private readonly input: Core,
    private readonly panes: Flowing,
    client: ClientMeasure,
  ) {
    super(input, panes, client)
  }

  /** The rules on one diagram on one canvas: the panels, forms and bars placed by its cards and lines, the wheel and the fingers. */
  onDiagram(random: Random, s: Situation, canvas: CanvasSize): void {
    const camera = this.cameraOver(random, s, canvas)
    const screen = s.cards.map((card) => onCanvas(card.box, camera))
    const panels = random() < 0.7 ? this.panelsOf(random, canvas) : []
    this.forms(random, s, canvas, camera, screen, panels)
    this.newCard(random, s, canvas, camera, panels)
    if (screen.length > 0) this.barOver(random, s, canvas, camera, screen, panels)
    this.wheel(random, camera, canvas)
    this.fingers(random, camera, canvas)
    this.pull(s)
    this.minimap(s, camera, canvas)
    const { canvas: rules } = this.input
    // Asked later than the rest: it draws from a stream of its own.
    const edges = seeded(Math.round(Math.abs(camera.x) * 97) + s.cards.length)
    const near = (length: number) => oneOf(edges, [edges() * 60 - 10, length - edges() * 60 + 10, edges() * length])
    const pointer = { x: near(canvas.width), y: near(canvas.height) }
    const pan = this.same('edgePan', () => ({ pointer, canvas }), () => rules.edgePan(pointer, canvas), () => {
      const [x, y] = (this.panes.system as unknown as System).calcAutoPan(pointer, canvas)
      return { x, y }
    })
    if (pan.x !== 0 && pan.y !== 0) counted(this.counts, 'a pan by the corner')
    const mark = this.same('markAt', () => ({ camera, canvas }), () => rules.markAt(camera, canvas), () => markAt(camera, canvas))
    // `setCenter` of Vue Flow's store, as `jumpToMark` calls it.
    this.same('lookAt', () => ({ mark, canvas }), () => rules.lookAt(mark, canvas), () => ({ x: canvas.width / 2 - mark.x * mark.zoom, y: canvas.height / 2 - mark.y * mark.zoom, zoom: mark.zoom }))
  }

  /** The diagram in the middle of the canvas, all of it or near in. */
  private cameraOver(random: Random, s: Situation, canvas: CanvasSize): Camera {
    const boxes = s.cards.map((card) => card.box)
    if (boxes.length === 0) return { x: random() * canvas.width, y: random() * canvas.height, zoom: 0.2 + random() * 1.8 }
    const [left, top] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
    const [width, height] = [Math.max(...boxes.map((b) => b.x + b.width)) - left, Math.max(...boxes.map((b) => b.y + b.height)) - top]
    const all = Math.min(1, canvas.width / (width + 80), canvas.height / (height + 80))
    const zoom = Math.max(0.1, Math.min(2, oneOf(random, [all, all, all * 1.7, 1, 0.1 + random() * 1.9])))
    const on = random() < 0.6 ? { x: left + width / 2, y: top + height / 2 } : (({ x, y }) => ({ x, y }))(oneOf(random, boxes))
    return { x: canvas.width / 2 - on.x * zoom, y: canvas.height / 2 - on.y * zoom, zoom }
  }

  private panelsOf(random: Random, { width, height }: CanvasSize): CanvasBox[] {
    const all = [
      { x: 0, y: height - 190.5, width: 210, height: 190.5 },
      { x: width - 180, y: height - 100, width: 172, height: 92 },
      { x: 8, y: 8, width: Math.min(300, width - 16), height: 40 },
      { x: width / 2 - 200.25, y: height - 60, width: 400.5, height: 48 },
      { x: width - 288, y: 56, width: 280, height: height * 0.6 },
    ]
    return all.filter(() => random() < 0.6)
  }

  private forms(random: Random, s: Situation, canvas: CanvasSize, camera: Camera, screen: CanvasBox[], panels: CanvasBox[]): void {
    const { canvas: rules } = this.input
    const some = <T>(all: readonly T[], most: number) => all.filter(() => random() < 0.5).slice(0, most)
    const size = { width: oneOf(random, [180, 270.5, 340]), height: oneOf(random, [40, 130, 290]) }
    const on = screen.length > 0 && random() < 0.8 ? oneOf(random, screen) : { x: random() * canvas.width, y: random() * canvas.height, width: 0, height: 0 }
    const form = {
      at: { x: on.x + on.width / 2, y: on.y + on.height / 2 },
      across: random() < 0.5,
      ...(random() < 0.3 && { above: random() < 0.9 }),
      size,
      ends: some(screen, 3),
      ...(random() < 0.7 && { cards: screen }),
      room: random() < 0.03 ? { width: canvas.width * 1e7, height: canvas.height } : canvas,
      panels,
    }
    this.same('placeForm', () => form, () => rules.placeForm(form), () => placeForm(form))
    const label = s.labels.length > 0 ? oneOf(random, s.labels) : undefined
    if (label) {
      const ends = s.cards.map((card) => card.box).filter(() => random() < 0.3)
      const asked = { label: label.at, route: label.route, form: size, ends, camera, room: canvas, panels, ...(random() < 0.7 && { cards: screen }) }
      const { scale } = this.same('placeLineForm', () => asked, () => rules.placeLineForm(asked), () => placeLineForm(asked))
      counted(this.counts, scale > 1 ? 'a form larger than its diagram' : 'a form as large as its diagram')
    }
    const toolbar = random() < 0.7 ? { x: canvas.width / 2 - 200, y: 60 + canvas.height - 56, width: 400, height: 44 } : undefined
    const card = { at: { x: on.x + on.width, y: on.y + 60 }, width: oneOf(random, [290, 360]), canvas: { x: 0, y: 60, ...canvas, height: random() < 0.2 ? 200 : canvas.height }, ...(toolbar && { toolbar }) }
    this.same('cardFormRoom', () => card, () => rules.cardFormRoom(card), () => cardFormRoom(card))
    for (const box of screen.slice(0, 5)) {
      const below = this.same('toolsBelow', () => ({ box, panels }), () => rules.toolsBelow(box, panels), () => toolsBelow(box, () => panels))
      if (below) counted(this.counts, 'tools under their card')
    }
    const cover = { x: canvas.width / 2 - 180, y: canvas.height - oneOf(random, [60, 220, 400]), width: 360, height: 400 }
    const lift = { cards: screen, cover, top: 56, gap: 12 }
    if (this.same('liftClearOf', () => lift, () => rules.liftClearOf(lift), () => liftClearOf(lift)) < 0) counted(this.counts, 'cards lifted clear of a form')
  }

  /** Where a new card goes: beside the last one, or anywhere. */
  private newCard(random: Random, s: Situation, canvas: CanvasSize, camera: Camera, panels: CanvasBox[]): void {
    const cards = s.cards.map((card) => card.box)
    const last = cards.at(-1)
    const usual = last && random() < 0.7 ? { x: last.x + (random() < 0.5 ? 0 : last.width + 60), y: last.y } : { x: Math.round(random() * 60) * 20, y: Math.round(random() * 40) * 20 }
    // A canvas as large, or a camera as far away, as a number can say.
    const far = random() < 0.03
    const asked = {
      usual,
      size: { width: 220, height: 120 },
      cards,
      gap: oneOf(random, [20, 40]),
      camera: far && random() < 0.5 ? { ...camera, x: 1e300 } : camera,
      room: far ? { width: canvas.width * 1e9, height: canvas.height } : canvas,
      panels,
      grid: 20,
      ...(random() < 0.3 && { around: { top: 72, side: 40, bottom: 40 } }),
      ...(random() < 0.4 && { beyond: random() < 0.9 }),
    }
    const place = this.same('placeInSight', () => asked, () => this.input.canvas.placeInSight(asked), () => placeInSight(asked))
    counted(this.counts, !place ? 'no place in sight' : place.x === usual.x && place.y === usual.y ? 'a new card where it was wanted' : 'a new card moved into sight')
  }

  private barOver(random: Random, s: Situation, canvas: CanvasSize, camera: Camera, screen: CanvasBox[], panels: CanvasBox[]): void {
    const at = Math.floor(random() * screen.length)
    const card = screen[at]!
    const cards = screen.filter((_, i) => i !== at)
    // Cards all over the canvas: the bar has to dock.
    if (random() < 0.08) for (let y = 0; y < canvas.height; y += 90) for (let x = 0; x < canvas.width; x += 200) cards.push({ x, y, width: 190, height: 80 })
    const labels = s.labels.map((label) => onCanvas({ x: label.at.x - 40, y: label.at.y - 11, width: 80, height: 22 }, camera))
    const names = cards.map((b) => ({ x: b.x + b.width * 0.1, y: b.y + b.height * 0.3, width: b.width * 0.8, height: b.height * oneOf(random, [0.2, 0.4]) }))
    const everywhere = random() < 0.1
    const saying = random() < 0.5
    const words = random() < 0.1 ? 0 : 143.5
    const asked = {
      card,
      size: { width: saying ? 180 + words : 180, height: 64 },
      plain: 44,
      words,
      saying,
      fine: random() < 0.6,
      cards,
      labels,
      own: labels.filter(() => random() < 0.3),
      ...(random() < 0.6 && { tools: { x: card.x + card.width - 30, y: card.y - 14, width: 44, height: 28 } }),
      panels,
      room: canvas,
      // Over a name wherever it goes: it cannot dock either.
      names: () => (everywhere ? [{ x: -1, y: -1, width: canvas.width + 2, height: canvas.height + 2 }] : names),
    }
    this.placedBar(asked, names)
  }

  /** The bar of a card walled in by others, but for one gap above it, in which its own tools lie: a seeded diagram has that once in thousands. */
  onWalledIn(random: Random): void {
    const [words, side] = [random() < 0.5 ? 143.5 : 0, 10 + random() * 20]
    const [width, height] = [180 + words + 2 * side, 64 + 2 * side]
    const [left, top] = [300 + random() * 100, 200 + random() * 100]
    const card = { x: left + width / 2 - 110, y: top + height + random() * 4, width: 220, height: 120 }
    const cards = [
      { x: -2000, y: -2000, width: 2000 + left, height: 6000 },
      { x: left + width, y: -2000, width: 3000, height: 6000 },
      { x: left, y: -2000, width, height: 2000 + top },
      { x: left, y: card.y + card.height + 2, width, height: 3000 },
    ]
    const tools = { x: card.x + card.width - 30, y: card.y - 30, width: 44, height: 28 }
    this.placedBar({ card, size: { width: 180 + words, height: 64 }, plain: 44, words, saying: words > 0, fine: random() < 0.6, cards, labels: [], own: [], tools, panels: [], room: { width: 1280, height: 800 }, names: () => cards }, cards)
  }

  private placedBar(asked: BarAsked, names: CanvasBox[]): void {
    const told = (rule: typeof placeBar) => {
      let named = false
      const placed = rule({
        ...asked,
        names: () => {
          named = true
          return asked.names()
        },
      })
      return { placed, named }
    }
    const { placed, named } = this.same('placeBar', () => ({ ...asked, names }), () => told(this.input.canvas.placeBar as typeof placeBar), () => told(placeBar))
    counted(this.counts, placed.beside ? 'a bar beside' : named ? 'a bar that asked for the names' : 'a bar further off')
    if (!placed.words) counted(this.counts, 'a bar of signs alone')
  }

  private wheel(random: Random, camera: Camera, canvas: CanvasSize): void {
    const limits = { min: canvas.width < 640 ? 0.1 : 0.2, max: 2 }
    let at = camera
    for (let i = 0; i < 3; i++) {
      const turn = turnOf(random, canvas)
      const from = at
      const pane = paneOf(this.panes, from, canvas, limits, turn.zoomKey)
      const after = pane.wheel(turn, canvas)
      pane.close()
      at = this.same('wheeled', () => ({ from, turn, canvas, limits }), () => {
        const ours = this.input.canvas.wheeled(from, turn, { canvas, ...limits })
        if (!sameButForPower(ours, after)) return ours
        counted(this.counts, POWER)
        return after
      }, () => after)
      // The page's own rule, for the canvas that has no Vue Flow (#105): it raises to a power as d3 does.
      this.same('wheeled in the page', () => ({ from, turn, canvas, limits }), () => wheeled(from, turn, canvas, limits), () => after)
      counted(this.counts, at.zoom !== from.zoom ? 'a wheel that zooms' : at.x !== from.x || at.y !== from.y ? 'a wheel that pans' : 'a wheel that moves nothing')
    }
  }

  /** Fingers, or the mouse, from the first down to the last up. */
  private fingers(random: Random, camera: Camera, canvas: CanvasSize): void {
    const { canvas: rules } = this.input
    const limits = { min: canvas.width < 640 ? 0.1 : 0.2, max: 2 }
    const pane = paneOf(this.panes, camera, canvas, limits)
    let hand: CanvasHand | undefined
    let paged: Hand | undefined
    let ours = camera
    const both = (what: 'down' | 'move' | 'up', fingers: readonly Finger[], reference: () => Camera) => {
      const [from, before] = [ours, hand]
      const after = this.same('touched', () => ({ from, before, what, fingers, limits }), () => {
        const answer = rules.touched(from, before, what, fingers, limits)
        hand = answer.hand
        return (ours = answer.camera)
      }, reference)
      this.same('touched in the page', () => ({ from, what, fingers, limits }), () => {
        const answer = touched(from, paged, what, fingers, limits)
        paged = answer.hand
        return answer.camera
      }, () => after)
      if (what === 'move') counted(this.counts, after.zoom !== from.zoom ? 'fingers that zoom' : after.x !== from.x || after.y !== from.y ? 'fingers that move the view' : 'fingers that move nothing')
      if (what === 'move' && inOnePoint(fingers)) counted(this.counts, 'fingers in one point')
    }
    if (random() < 0.3) {
      let at = { x: random() * canvas.width, y: random() * canvas.height }
      for (const what of ['down', 'move', 'move', 'move', 'up'] as const) {
        const by = oneOf(random, [0.5, 60])
        if (what === 'move') at = { x: at.x + (random() - 0.5) * 2 * by, y: at.y + (random() - 0.5) * 2 * by }
        both(what, what === 'up' ? [] : [{ id: 0, ...at }], () => pane.mouse(what, at))
      }
    } else {
      let fingers: Finger[] = []
      for (let i = 0; i < 12; i++) {
        // The view moved by something else under the fingers.
        if (random() < 0.06) {
          ours = { x: ours.x + 40, y: ours.y - 25.5, zoom: Math.min(2, ours.zoom * 1.1) }
          pane.set(ours)
          counted(this.counts, 'a view moved under the fingers')
        }
        const next = nextTouch(random, fingers, canvas, i * 10)
        fingers = next.fingers
        both(next.what, fingers, () => pane.touch(next.what, fingers))
      }
    }
    pane.close()
  }

  /** A card pulled at a corner or a side, every step taken. */
  private pull(s: Situation): void {
    const random = drawnFor(`pulled ${s.scene ?? s.name}`)
    const small = { x: random() * 300, y: random() * 300, width: oneOf(random, [20, 40, 60.5]), height: oneOf(random, [20, 40, 70]) }
    const was = s.cards.length > 0 && random() < 0.8 ? oneOf(random, s.cards).box : small
    const [grip, from] = [oneOf(random, GRIPS), { x: was.x + random() * was.width, y: was.y + random() * was.height }]
    const handle = new Handle(this.panes, was, grip, from, () => true)
    let to = from
    for (to of pullsOf(random, from)) {
      const asked = { was, grip, from, to }
      const box = this.same('pulledBox', () => asked, () => this.input.canvas.pulledBox(asked), () => handle.to(to))
      if (was.width < SMALLEST.width || was.height < SMALLEST.height) counted(this.counts, 'a card smaller than the least pulled')
      if (box.width === leastSize(was).width || box.height === leastSize(was).height) counted(this.counts, 'a card pulled to the least')
    }
    handle.letGo(to)
  }

  private minimap(s: Situation, camera: Camera, canvas: CanvasSize): void {
    const random = drawnFor(`minimap ${s.scene ?? s.name}`)
    const cards = s.cards.map((card) => card.box)
    const map = oneOf(random, [{ width: 180, height: 120 }, { width: 240.5, height: 100 }])
    const steps = Array.from({ length: 3 }, () => ({ x: (random() - 0.5) * 60, y: (random() - 0.5) * 60 }))
    const scaled = { cards, camera, canvas, map }
    this.same('minimapScale', () => scaled, () => this.input.canvas.minimapScale(scaled), () => minimapScale(this.panes.system as unknown as System, cards, camera, canvas, map))
    // The page's own rule, for the canvas that has no Vue Flow (#105).
    this.same('minimapScale in the page', () => scaled, () => scaleInPage(cards, camera, canvas, map), () => minimapScale(this.panes.system as unknown as System, cards, camera, canvas, map))
    const pane = paneOf(this.panes, camera, canvas, { min: 0.1, max: 2 })
    const after = pane.dragMinimap(cards, map, canvas, steps)
    pane.close()
    let from = camera
    steps.forEach((by, i) => {
      const [asked, start] = [{ cards, camera: from, canvas, map, by }, from]
      from = this.same('minimapDragged', () => asked, () => this.input.canvas.minimapDragged(asked), () => after[i]!)
      this.same('minimapDragged in the page', () => asked, () => dragged(start, by, scaleInPage(cards, start, canvas, map)), () => after[i]!)
    })
  }

  /** The rules that need no diagram: keys, marks, what floats in the window. */
  onNothing(random: Random): void {
    const { canvas: rules } = this.input
    const window = random() < 0.1 ? { width: 200, height: 150 } : { width: 300 + random() * 1500, height: 300 + random() * 900 }
    const at = { x: random() * window.width, y: random() * window.height }
    const what = oneOf(random, Object.keys(FLOATS) as Floating[])
    this.same('placeFloating', () => ({ what, at, window }), () => rules.placeFloating(what, at, window), () => placeFloating(what, at, window))
    const count = Math.floor(random() * 14)
    this.same('placeRing', () => ({ count, at, window }), () => rules.placeRing(count, at, window), () => placeRing(count, at, window))
    const row = { narrow: random() < 0.5, width: oneOf(random, [390, 639.5, 640, 1200]), forming: random() < 0.3 }
    this.same('barTakesRow', () => row, () => rules.barTakesRow(row), () => barTakesRow(row))
    const room = { x: random() * 300, y: 60, width: 300 + random() * 600, height: 700.25 }
    const tools = { x: room.x + random() * 80, y: 690 + random() * 20, width: 200 + random() * 200, height: 44 + random() * 4 }
    const inRow = { need: 100 + random() * 700, tools, room }
    this.same('placeInRow', () => inRow, () => rules.placeInRow(inRow), () => placeInRow(inRow))
    const left = { width: 200 + random() * 700, room: oneOf(random, [390, 640, 1024, 1440]), ...(random() < 0.7 && { zoom: 500 + random() * 600 }) }
    this.same('toolbarLeft', () => left, () => rules.toolbarLeft(left), () => toolbarLeft(left))
    this.keys(random)
    this.marks(random)
  }

  private keys(random: Random): void {
    const { canvas: rules } = this.input
    const some = (chance: number) => random() < chance
    const press = pressedOf(random)
    const { where: place, open } = openOf(random)
    const where: KeyWhere = { ...place, ...(some(0.1) && { line: 'line 1' }), ...(some(0.15) && { card: { id: 'card 1', opens: some(0.7) } }) }
    const before: KeyBefore = { ...open, ...(some(0.4) && { up: true }), ...(some(0.15) && { locked: true }), ...(some(0.8) && { cards: Math.floor(random() * 3) }), ...(some(0.5) && { groupable: some(0.8) }), ...(some(0.2) && { item: some(0.8) }) }
    const answer = this.same('keyPressed', () => ({ press, where, before }), () => rules.keyPressed(press, where, before), () => keyPressed(press, where, before))
    counted(this.counts, answer.deed ? `key: ${answer.deed.do}` : 'key: nothing')
    const on = { on: some(0.6), last: some(0.5), bar: some(0.6), playing: some(0.2) }
    const card = this.same('keyOnCard', () => ({ press, on }), () => rules.keyOnCard(press, on), () => keyOnCard(press, on))
    if (card) counted(this.counts, `on a card: ${card.do}`)
    const [index, count] = [Math.floor(random() * 5) - 1, Math.floor(random() * 5)]
    const line = this.same('keyOnLine', () => ({ press, index, count }), () => rules.keyOnLine(press, index, count), () => keyOnLine(press, index, count))
    if (line) counted(this.counts, `on a line: ${line.do}`)
    const lines = ['a', 'b', 'c', 'd'].slice(0, count)
    const [last, forward] = [oneOf(random, [undefined, 'b', 'd', 'gone']), some(0.5)]
    this.same('lineToEnter', () => ({ lines, last, forward }), () => rules.lineToEnter(lines, last, forward), () => lineToEnter(lines, last, forward))
    this.same('keyInBar', () => press, () => rules.keyInBar(press), () => keyInBar(press))
  }

  private marks(random: Random): void {
    const { canvas: rules } = this.input
    const key = () => oneOf(random, [{ key: 'm' }, { key: 'M', code: 'KeyM' }, { key: 'µ', code: 'KeyM' }, { key: '1' }, { key: '!', code: 'Digit1' }, { key: '7', code: 'Numpad7' }, { key: '0' }, { key: '0', code: 'Digit0' }, { key: 'x', code: 'KeyX' }, { key: 'Escape' }, { key: '12' }])
    let state: MarkKeys = MARK_KEYS_IDLE
    for (let i = 0; i < 8; i++) {
      const press: MarkPressed = random() < 0.65 ? { type: 'down', ...key(), ...(random() < 0.2 && { repeat: random() < 0.8 }), ...(random() < 0.1 && { mod: true }) } : random() < 0.9 ? { type: 'up', ...key() } : { type: 'blur' }
      const from = state
      const { state: next, action } = this.same('markKey', () => ({ from, press }), () => rules.markKey(from, press), () => markKey(from, press))
      state = next
      if (action) counted(this.counts, `marks: ${action.do}`)
    }
    const number = () => oneOf<unknown>(random, [0, 12.5, -3e5, 1, 0.4, -1, null, '1', undefined, true])
    const mark = () => oneOf<unknown>(random, [{ x: random() * 900, y: -random() * 900, zoom: 0.1 + random() }, { x: 1, y: 2, zoom: 0.5, more: 'x' }, { x: number(), y: number(), zoom: number() }, null, 'mark', 4, [1, 2, 3]])
    const names = ['1', '2', '3', '9', '10', '0', '-1', '1.5', '1.0', '01', ' 2', '\u00a03\n', '0x4', '0b101', '0o6', '0X7', '-0x1', '+5', '8e0', '80e-1', '.6e1', '7.', 'x', '', 'Infinity', '1_0', '4n', '0x', '1e', '５']
    const kept = oneOf<unknown>(random, [Object.fromEntries(Array.from({ length: 6 }, () => [oneOf(random, names), mark()])), Array.from({ length: Math.floor(random() * 12) }, mark), null, 'marks', 7, { 1: mark(), 2: mark() }])
    const marks = this.same('marksOf', () => kept, () => rules.marksOf(kept), () => marksOf(JSON.parse(JSON.stringify(kept))))
    const numbers = Object.keys(marks).map(Number)
    counted(this.counts, 'marks kept', numbers.length)
    const one = 1 + Math.floor(random() * 9)
    this.same('markWords', () => numbers, () => [rules.markWords.lit(numbers), rules.markWords.set(one), rules.markWords.missing(one)], () => [MARK_WORDS.lit(numbers), MARK_WORDS.set(one), MARK_WORDS.missing(one)])
  }
}
export { seeded }
