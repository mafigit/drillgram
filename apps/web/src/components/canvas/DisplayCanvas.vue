<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import type { EdgeChange } from '@xyflow/vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import type { Pen } from '../../export/itemElement'
import type { Box, Piece } from '../../scene/picture'
import CanvasThings from './CanvasThings.vue'
import { clickCounter, isDoubleTap } from './doubleTap'
import type { Tap } from './doubleTap'
import type { LivePicture } from './livePicture'
import { ZOOM_STEP, centred, zoomed } from './camera'
import type { View } from './fit'
import { moved, touched, wheeled } from './gesture'
import type { Hand } from './gesture'
import type { HandleOf } from './handles'
import { Painter, markersIn, pageColour } from './painter'
import { provideSurface } from './surface'
import { LINE_SELECTOR } from './things'
import { CANVAS_ACTIONS, CANVAS_FADED } from './types'
import type { ConnectionEdge, ObjectNode } from './types'

// A canvas that paints the picture of a view (livePicture.ts, #105), for reading a diagram: no Vue
// Flow in it. One SVG under one CSS transform, in it what the tiles in sight show (painter.ts); the
// wheel, the mouse and fingers by the rules in gesture.ts, which are Vue Flow's. Over the painting an
// element for each card and line, for a press, the keyboard and a screen reader (CanvasThings.vue);
// what a press or a key selects is as on Vue Flow's canvas, and said to the editor by its events.
// What stands on the canvas comes in the slot and finds the camera by `useCanvasSurface` (surface.ts).
//
// The camera is written to the page by hand, not by the template: a step of a pan renders nothing.
const props = defineProps<{
  /** What is painted: empty while its fonts are on their way. */
  picture: LivePicture
  /** What each piece is to a hand, the keyboard and a screen reader; one without is painted only. */
  handle: HandleOf
  /** The cards where they stand, and which are selected. */
  nodes: readonly ObjectNode[]
  /** The lines: which are chosen, faded or show which way they run. */
  edges: readonly ConnectionEdge[]
  /** The keys that add to a selection, or that every press does ("Select several"). */
  multiSelectionKeyCode?: string[] | boolean
  /** What a screen reader is told of the keys on a card. */
  ariaLabelConfig?: { 'node.a11yDescription.default': string }
  /** What the frame of an opened box says while nothing is inside. */
  empty?: string
  minZoom: number
  maxZoom: number
  /** What of the pieces that are no card and no line of the view is chosen (a message, a line to the frame), and of a flow that is played: the step that is on, what steps back. By the pieces' ids. */
  marks?: { chosen?: string; current?: string; faded: ReadonlySet<string> }
  /** The URL of an icon's picture. */
  icon: (name: string) => string | undefined
}>()
const emit = defineEmits<{
  'update:nodes': [nodes: ObjectNode[]]
  edgesChange: [changes: EdgeChange[]]
  paneClick: [event: MouseEvent]
  paneContextMenu: [event: MouseEvent]
  nodeContextMenu: [on: { event: MouseEvent; node: ObjectNode }]
  /** The name of a frame around cards was pressed. */
  groupPress: [id: string, also: boolean]
  /** What is chosen by a press or a key and is no card and no line of the view. */
  pick: [piece: Piece]
}>()
defineOptions({ inheritAttrs: false })

const root = useTemplateRef<HTMLElement>('root')
const pane = useTemplateRef<HTMLElement>('pane')
const world = useTemplateRef<HTMLElement>('world')
const host = useTemplateRef<SVGGElement>('host')
const over = useTemplateRef<HTMLElement>('over')
const markers = useTemplateRef<SVGDefsElement>('markers')
const dots = useTemplateRef<SVGPatternElement>('dots')
const dot = useTemplateRef<SVGCircleElement>('dot')

const id = useId()
const camera = shallowRef<View>({ x: 0, y: 0, zoom: 1 })
const dimensions = ref({ width: 0, height: 0 })
const limits = computed(() => ({ min: props.minZoom, max: props.maxZoom }))

// The painting.
const pen: Pen = {
  colour: pageColour,
  marker: ({ head, paint }) => `${id}-${head}-${typeof paint === 'object' ? Object.values(paint)[0] : paint}`.replace(/[^\w-]/g, '_'),
  icon: (name) => props.icon(name),
}
let painter: Painter | undefined
/** All there is, in the picture's order, as it is drawn near: what stands over the painting (CanvasThings.vue). */
const things = shallowRef<readonly Piece[]>([])
const EVERYWHERE: Box = { x: -1e9, y: -1e9, width: 2e9, height: 2e9 }
function paint() {
  if (!painter) return
  markers.value?.replaceChildren(...markersIn(document, painter.show(), pen))
  things.value = props.picture.pieces(EVERYWHERE, 1).pieces
}
/** Between the dots of the ground, and how wide one is, px of the diagram. */
const GROUND = { gap: 24, dot: 1.5 }
// How large the view is shown, for what keeps its size on the screen (`--zoom`: a button, the ring of
// what has the focus, for a finger what finds a line). The browser styles all anew that it is written
// over, half a second in WebKit with 5,000 cards: so it is written on just these, and where they are
// many once the view rests, and so many a frame. Until then they grow and shrink with their card.
const RESTS = 150
let hand: Hand | undefined
const A_FRAME = 500
const FEW = 100
const SIZED = window.matchMedia?.('(pointer: coarse)').matches ? '.canvas-open, .canvas-line-hit' : '.canvas-open'
let resting: ReturnType<typeof setTimeout> | undefined
let sizing = 0
function write(on: HTMLElement | SVGElement) {
  const zoom = String(camera.value.zoom)
  if (on.style.getPropertyValue('--zoom') === zoom) return false
  on.style.setProperty('--zoom', zoom)
  return true
}
/** What has the focus, the painted line of it too. */
function sizeFocus() {
  const on = over.value?.querySelector<HTMLElement | SVGElement>(':focus')
  if (on) write(on)
  if (focusedLine.value === undefined) host.value?.style.removeProperty('--zoom')
  else write(host.value!)
}
const sized = () => over.value?.querySelectorAll<HTMLElement | SVGElement>(SIZED) ?? []
function size() {
  sizeStop()
  // Not under a press: what it went down on is what it is let go of.
  if (hand) return sizeSoon()
  sizeFocus()
  const waiting = [...sized()]
  const some = () => {
    for (let written = 0; written < A_FRAME && waiting.length > 0; ) if (write(waiting.pop()!)) written++
    if (waiting.length > 0) sizing = requestAnimationFrame(some)
  }
  some()
}
function sizeStop() {
  clearTimeout(resting)
  cancelAnimationFrame(sizing)
}
function sizeSoon() {
  sizeStop()
  if (!hand && sized().length <= FEW) size()
  else resting = setTimeout(size, RESTS)
}
onBeforeUnmount(sizeStop)
function look() {
  const { x, y, zoom } = camera.value
  world.value?.style.setProperty('transform', `translate(${x}px, ${y}px) scale(${zoom})`)
  const gap = GROUND.gap * zoom
  for (const [name, value] of Object.entries({ x: x % gap, y: y % gap, width: gap, height: gap, patternTransform: `translate(-${gap / 2},-${gap / 2})` })) dots.value?.setAttribute(name, String(value))
  for (const name of ['cx', 'cy', 'r']) dot.value?.setAttribute(name, String((GROUND.dot * zoom) / 2))
  painter?.look(camera.value, dimensions.value)
}
function measured() {
  const { clientWidth: width = 0, clientHeight: height = 0 } = root.value ?? {}
  if (width !== dimensions.value.width || height !== dimensions.value.height) dimensions.value = { width, height }
}
onMounted(() => {
  measured()
  painter = new Painter(host.value!, pen, props.picture)
  size()
  paint()
  look()
  mark()
})

// What is selected, stepped back or pointed out is the editor's to say; the painter marks it.
const fadedCards = inject(CANVAS_FADED)
const focusedLine = ref<string>()
const linesThat = (is: (edge: ConnectionEdge) => unknown) => new Set(props.edges.filter(is).map(({ id }) => id))
const chosen = computed(() => linesThat((edge) => edge.selected))
const given = (id?: string) => (id === undefined ? [] : [id])
function mark() {
  const lines = (ids: Iterable<string>) => [...ids].map((id) => `line:${id}`)
  // Under a perspective the picture has them faded already.
  const drawnFaded = new Set(things.value.flatMap(({ id, faded }) => (faded ? [id] : [])))
  painter?.mark('is-faded', new Set([...[...(fadedCards?.value ?? [])].map((id) => `card:${id}`).filter((id) => !drawnFaded.has(id)), ...lines(linesThat((edge) => String(edge.class).split(' ').includes('faded'))), ...(props.marks?.faded ?? [])]))
  painter?.mark('is-chosen', new Set([...lines(chosen.value), ...given(props.marks?.chosen)]))
  painter?.mark('is-flowing', new Set(lines(linesThat((edge) => edge.data?.flowing))))
  painter?.mark('is-focused', new Set(focusedLine.value === undefined ? [] : lines([focusedLine.value])))
}
watch([() => props.edges, () => props.marks, () => fadedCards?.value, focusedLine, things], mark, { flush: 'post' })
useResizeObserver(root, measured)
watch(() => props.picture.edition.value, paint, { flush: 'post' })
watch([camera, dimensions], look, { flush: 'post' })
watch(() => camera.value.zoom, sizeSoon, { flush: 'post' })
watch(things, size, { flush: 'post' })
watch(focusedLine, sizeFocus, { flush: 'post' })

// Gliding: the view moves to a place over some ms, at once for a reader who asked for less motion;
// a hand on the canvas takes it over where it is.
let gliding: { frame: number; done: () => void } | undefined
function stop() {
  if (!gliding) return
  cancelAnimationFrame(gliding.frame)
  gliding.done()
  gliding = undefined
}
onBeforeUnmount(() => {
  stop()
  painter?.stop()
})
function go(to: View, duration = 0): Promise<void> {
  stop()
  if (duration <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    camera.value = to
    return Promise.resolve()
  }
  const from = camera.value
  const middleOf = (view: View) => ({ x: (dimensions.value.width / 2 - view.x) / view.zoom, y: (dimensions.value.height / 2 - view.y) / view.zoom })
  const [a, b] = [middleOf(from), middleOf(to)]
  return new Promise((done) => {
    let began: number | undefined
    const step = (now: number) => {
      began ??= now
      const part = Math.min(1, (now - began) / duration)
      if (part === 1) {
        gliding = undefined
        camera.value = to
        done()
        return
      }
      const eased = part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2
      camera.value = centred({ x: a.x + (b.x - a.x) * eased, y: a.y + (b.y - a.y) * eased }, from.zoom * (to.zoom / from.zoom) ** eased, dimensions.value)
      gliding = { frame: requestAnimationFrame(step), done }
    }
    gliding = { frame: requestAnimationFrame(step), done }
  })
}
const zoomBy = (factor: number) => go(zoomed(camera.value, camera.value.zoom * factor, { x: dimensions.value.width / 2, y: dimensions.value.height / 2 }, limits.value))

const byId = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
provideSurface({
  root,
  transform: computed(() => [camera.value.x, camera.value.y, camera.value.zoom] as const),
  dimensions,
  minZoom: computed(() => props.minZoom),
  maxZoom: computed(() => props.maxZoom),
  ownZoom: true,
  getNodes: computed(() => props.nodes),
  getNode: (one) => byId.value.get(one),
  setViewport: (view) => go(view),
  setCenter: (x, y, { zoom, duration }) => go(centred({ x, y }, zoom, dimensions.value), duration),
  zoomIn: () => zoomBy(ZOOM_STEP),
  zoomOut: () => zoomBy(1 / ZOOM_STEP),
})

// Selecting, as Vue Flow does it: a press on a card selects it alone, with a key held it adds it or
// takes it out; one on a line chooses it; one on neither lets all go.
const actions = inject(CANVAS_ACTIONS)
const KEYS: Record<string, 'ctrlKey' | 'metaKey' | 'shiftKey'> = { Control: 'ctrlKey', Meta: 'metaKey', Shift: 'shiftKey' }
const adds = (event: MouseEvent | KeyboardEvent) => props.multiSelectionKeyCode === true || (Array.isArray(props.multiSelectionKeyCode) && props.multiSelectionKeyCode.some((key) => KEYS[key] !== undefined && event[KEYS[key]]))
function selectCards(wanted: (node: ObjectNode) => boolean) {
  if (props.nodes.some((node) => (node.selected ?? false) !== wanted(node))) emit('update:nodes', props.nodes.map((node) => ((node.selected ?? false) === wanted(node) ? node : { ...node, selected: wanted(node) })))
}
function selectCard(id: string, also: boolean) {
  const now = byId.value.get(id)?.selected ?? false
  if (also) selectCards((node) => (node.id === id ? !now : (node.selected ?? false)))
  else selectCards((node) => node.id === id)
}
function letGo() {
  selectCards(() => false)
  if (chosen.value.size > 0) emit('edgesChange', [...chosen.value].map((id) => ({ type: 'select', id, selected: false })))
}
const cardIn = (event: Event) => (event.target as Element).closest<HTMLElement>('.canvas-card')
const lineIn = (event: Event) => (event.target as Element).closest(LINE_SELECTOR)?.getAttribute('data-id') ?? undefined

/** The piece an event is on that is chosen by itself: neither a card nor a line of the view. */
function pickIn(event: Event): Piece | undefined {
  const id = (event.target as Element).closest('[data-pick]')?.getAttribute('data-pick')
  return id ? things.value.find((piece) => piece.id === id) : undefined
}

function onClick(event: MouseEvent) {
  const card = cardIn(event)?.dataset.id
  const line = lineIn(event)
  const pick = pickIn(event)
  if (card !== undefined) {
    selectCard(card, adds(event))
    if (secondTap(event)) openByPress(event)
  } else if (line !== undefined) emit('edgesChange', [{ type: 'select', id: line, selected: true }])
  else if (pick) emit('pick', pick)
  else {
    letGo()
    emit('paneClick', event)
  }
}
/** A double-click opens a box with parts (J123), but on a button or a link of its card. */
function openByPress(event: MouseEvent) {
  const id = cardIn(event)?.dataset.id
  const data = id === undefined ? undefined : byId.value.get(id)?.data
  if (data?.opens && data.parts > 0 && !(event.target as Element).closest('button, a')) actions?.open(id!)
}
// Two taps of a finger, for which WebKit sends no double-click (doubleTap.ts).
const clicks = clickCounter()
let finger: number | undefined
let lastTap: Tap | undefined
useEventListener(pane, 'pointerdown', (event: PointerEvent) => (finger = event.pointerType === 'touch' ? performance.now() : undefined))
function secondTap(event: MouseEvent): boolean {
  if (finger === undefined || props.multiSelectionKeyCode === true) return ((lastTap = undefined), false)
  const before = lastTap && { ...lastTap, answered: lastTap.answered ?? finger }
  const tap: Tap = { at: finger, x: event.clientX, y: event.clientY, click: clicks() }
  lastTap = tap
  requestAnimationFrame(() => setTimeout(() => (tap.answered = performance.now())))
  if (!isDoubleTap(before, tap)) return false
  lastTap = undefined
  return true
}
function onContextMenu(event: MouseEvent) {
  const node = byId.value.get(cardIn(event)?.dataset.id ?? '')
  if (node) emit('nodeContextMenu', { event, node })
  else if (lineIn(event) === undefined && !pickIn(event)) emit('paneContextMenu', event)
}
/** Enter and Space select what has the focus, Escape lets it go; the editor's own keys come before (useCanvasKeys.ts) and after. */
function onKey(event: KeyboardEvent) {
  const on = event.target as HTMLElement
  const [card, line, pick] = [cardIn(event), lineIn(event), pickIn(event)]
  if (pick && ['Enter', ' '].includes(event.key)) {
    event.preventDefault()
    emit('pick', pick)
  }
  if (!['Enter', ' ', 'Escape'].includes(event.key) || (card !== on && !on.matches(LINE_SELECTOR))) return
  const wanted = event.key !== 'Escape'
  if (card) {
    if (wanted) selectCard(card.dataset.id!, adds(event))
    else selectCards((node) => node.id !== card.dataset.id && (node.selected ?? false))
  } else if (line !== undefined) emit('edgesChange', [{ type: 'select', id: line, selected: wanted }])
  if (!wanted) on.blur()
}
/** A card or a part of a diagram out of sight comes to the middle as the keyboard comes to it. */
function onFocusIn(event: FocusEvent) {
  const card = cardIn(event)
  focusedLine.value = lineIn(event)
  sizeFocus()
  const on = event.target as Element
  if ((card && card !== on) || !on.matches(':focus-visible')) return
  const node = byId.value.get(card?.dataset.id ?? '')
  const box = node ? { ...node.position, width: Number(node.width ?? 0), height: Number(node.height ?? 0) } : pickIn(event)?.box
  if (!box) return
  const { x, y, zoom } = camera.value
  const [left, top] = [box.x * zoom + x, box.y * zoom + y]
  if (left < dimensions.value.width && left + box.width * zoom > 0 && top < dimensions.value.height && top + box.height * zoom > 0) return
  void go(centred({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, zoom, dimensions.value))
}

// The wheel, the mouse and fingers. What is painted takes no pointer: it comes and goes as the view
// moves, and the browser sends a finger's moves to the element it went down on, there or not. What
// stands over it stays.
const mac = /mac/i.test(navigator.userAgent)
/** A place in the window as one on the canvas. */
function onCanvas({ clientX, clientY }: { clientX: number; clientY: number }) {
  const { left, top } = root.value!.getBoundingClientRect()
  return { x: clientX - left, y: clientY - top }
}
useEventListener(
  pane,
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault()
    stop()
    const turn = { at: onCanvas(event), x: event.deltaX, y: event.deltaY, mode: event.deltaMode, ctrl: event.ctrlKey, shift: event.shiftKey, zoomKey: mac ? event.metaKey : event.ctrlKey, mac }
    camera.value = wheeled(camera.value, turn, dimensions.value, limits.value)
  },
  { passive: false },
)

const held = ref(false)
function hands(what: 'down' | 'move' | 'up', fingers: { id: number; x: number; y: number }[]) {
  if (what === 'down') stop()
  const now = touched(camera.value, hand, what, fingers, limits.value)
  hand = now.hand
  camera.value = now.camera
}
const MOUSE = -1
let pressed: { x: number; y: number } | undefined
useEventListener(pane, 'mousedown', (event: MouseEvent) => {
  // The left button and the wheel's.
  if (event.button > 1 || event.ctrlKey) return
  // The wheel's would start to scroll by itself where there is anything to scroll.
  if (event.button === 1) event.preventDefault()
  pressed = onCanvas(event)
  held.value = true
  hands('down', [{ id: MOUSE, ...pressed }])
})
useEventListener(window, 'mousemove', (event: MouseEvent) => held.value && hands('move', [{ id: MOUSE, ...onCanvas(event) }]))
useEventListener(window, 'mouseup', (event: MouseEvent) => {
  if (!held.value) return
  held.value = false
  hands('up', [])
  // The click that ends a pan presses nothing.
  if (pressed && moved(pressed, onCanvas(event))) {
    const nothing = (click: MouseEvent) => click.stopPropagation()
    window.addEventListener('click', nothing, { capture: true })
    setTimeout(() => window.removeEventListener('click', nothing, { capture: true }))
  }
})
const fingersOf = (event: TouchEvent) => [...event.touches].filter(({ target }) => target instanceof Node && pane.value?.contains(target)).map((touch) => ({ id: touch.identifier, ...onCanvas(touch) }))
useEventListener(pane, 'touchstart', (event: TouchEvent) => hands('down', fingersOf(event)), { passive: true })
useEventListener(pane, 'touchmove', (event: TouchEvent) => hands('move', fingersOf(event)), { passive: true })
useEventListener(pane, ['touchend', 'touchcancel'], (event: TouchEvent) => hands('up', fingersOf(event)), { passive: true })
</script>

<template>
  <!-- Clipped, not hidden: a hidden overflow scrolls to what takes the focus, beside the camera. -->
  <div ref="root" class="display-canvas relative size-full overflow-clip">
    <span :id="`${id}-keys`" hidden>{{ ariaLabelConfig?.['node.a11yDescription.default'] }}</span>
    <div
      ref="pane"
      class="absolute inset-0 touch-none select-none"
      :class="held ? 'cursor-grabbing' : 'cursor-grab'"
      data-testid="canvas-pane"
      @click="onClick"
      @dblclick="openByPress"
      @contextmenu="onContextMenu"
      @keydown="onKey"
      @focusin="onFocusIn"
      @focusout="focusedLine = undefined"
    >
      <svg class="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        <pattern :id="`${id}-ground`" ref="dots" patternUnits="userSpaceOnUse"><circle ref="dot" fill="var(--canvas-dot)" /></pattern>
        <rect width="100%" height="100%" :fill="`url(#${id}-ground)`" />
      </svg>
      <div ref="world" class="canvas-camera pointer-events-none absolute top-0 left-0 origin-top-left">
        <svg class="canvas-painting absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true" data-testid="painting">
          <defs ref="markers" />
          <g ref="host" />
        </svg>
        <div ref="over">
          <CanvasThings :pieces="things" :handle="handle" :nodes="byId" :chosen="chosen" :picked="marks?.chosen" :current="marks?.current" :keys="`${id}-keys`" :empty="empty" @group="(id, also) => emit('groupPress', id, also)" />
        </div>
      </div>
    </div>
    <slot />
  </div>
</template>
