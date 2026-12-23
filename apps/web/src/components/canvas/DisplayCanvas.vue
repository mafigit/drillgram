<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import type { Pen } from '../../export/itemElement'
import type { LivePicture } from './livePicture'
import { ZOOM_STEP, centred, zoomed } from './camera'
import type { View } from './fit'
import { moved, touched, wheeled } from './gesture'
import type { Hand } from './gesture'
import { Painter, markersIn, pageColour } from './painter'
import { provideSurface } from './surface'
import type { Placed } from './surface'

// A canvas that paints the picture of a view (livePicture.ts, #105), for reading a diagram: no Vue
// Flow in it. One SVG under one CSS transform, in it what the tiles in sight show (painter.ts); the
// wheel, the mouse and fingers by the rules in gesture.ts, which are Vue Flow's. What stands on the
// canvas comes in the slot and finds the camera by `useCanvasSurface` (surface.ts).
//
// The camera is written to the page by hand, not by the template: a step of a pan renders nothing.
const props = defineProps<{
  /** What is painted: empty while its fonts are on their way. */
  picture: LivePicture
  /** The cards where they stand: what a fit goes by. */
  nodes: readonly Placed[]
  minZoom: number
  maxZoom: number
  /** The URL of an icon's picture. */
  icon: (name: string) => string | undefined
}>()

const root = useTemplateRef<HTMLElement>('root')
const pane = useTemplateRef<HTMLElement>('pane')
const world = useTemplateRef<HTMLElement>('world')
const host = useTemplateRef<SVGGElement>('host')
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
function paint() {
  if (painter) markers.value?.replaceChildren(...markersIn(document, painter.show(), pen))
}
/** Between the dots of the ground, and how wide one is, px of the diagram. */
const GROUND = { gap: 24, dot: 1.5 }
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
  paint()
  look()
})
useResizeObserver(root, measured)
watch(() => props.picture.edition.value, paint, { flush: 'post' })
watch([camera, dimensions], look, { flush: 'post' })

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
  getNodes: computed(() => props.nodes),
  getNode: (one) => byId.value.get(one),
  setViewport: (view) => go(view),
  setCenter: (x, y, { zoom, duration }) => go(centred({ x, y }, zoom, dimensions.value), duration),
  zoomIn: () => zoomBy(ZOOM_STEP),
  zoomOut: () => zoomBy(1 / ZOOM_STEP),
})

// The wheel, the mouse and fingers. What is painted takes no pointer: it comes and goes as the view
// moves, and the browser sends a finger's moves to the element it went down on, there or not.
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

let hand: Hand | undefined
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
  <div ref="root" class="display-canvas relative size-full">
    <div ref="pane" class="absolute inset-0 touch-none select-none" :class="held ? 'cursor-grabbing' : 'cursor-grab'" data-testid="canvas-pane">
      <svg class="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        <pattern :id="`${id}-ground`" ref="dots" patternUnits="userSpaceOnUse"><circle ref="dot" fill="var(--canvas-dot)" /></pattern>
        <rect width="100%" height="100%" :fill="`url(#${id}-ground)`" />
      </svg>
      <div ref="world" class="pointer-events-none absolute top-0 left-0 origin-top-left">
        <svg class="absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true" data-testid="painting">
          <defs ref="markers" />
          <g ref="host" />
        </svg>
      </div>
    </div>
    <slot />
  </div>
</template>
