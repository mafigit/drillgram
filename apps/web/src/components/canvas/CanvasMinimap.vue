<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { useEventListener } from '@vueuse/core'
import CanvasPanel from './CanvasPanel.vue'
import { minimapDragged, minimapScale, onMinimap, wheeled } from './gesture'
import MinimapCards from './MinimapCards.vue'
import { useCanvasSurface, viewOf } from './surface'

// The minimap of a canvas without Vue Flow (surface.ts), in the place, the look and with the slot of
// Vue Flow's MiniMap: the whole diagram small, what is not on the screen under a veil. A drag in it
// moves the view, the wheel over it zooms (gesture.ts).
const props = defineProps<{ position: 'top-right'; ariaLabel: string; width: number; height: number; /** Px of the minimap left clear around what it shows, at the size without them. */ offsetScale: number }>()
defineSlots<{ 'node-object'(card: { id: string; selected: boolean; position: { x: number; y: number }; dimensions: { width: number; height: number } }): unknown }>()

const surface = useCanvasSurface()
const camera = viewOf(surface)
const map = computed(() => ({ width: props.width, height: props.height }))
const boxes = computed(() => surface.getNodes.value.map(({ position, width, height }) => ({ ...position, width: Number(width ?? 0), height: Number(height ?? 0) })))
const scale = computed(() => minimapScale(boxes.value, camera.value, surface.dimensions.value, map.value))
/** What of the diagram the picture shows, with the air around it. */
const view = computed(() => {
  const shown = onMinimap(boxes.value, camera.value, surface.dimensions.value)
  const [width, height] = [(props.width + 2 * props.offsetScale) * scale.value, (props.height + 2 * props.offsetScale) * scale.value]
  return { x: shown.x + shown.width / 2 - width / 2, y: shown.y + shown.height / 2 - height / 2, width, height }
})
/** All of it, but for what is on the screen. */
const veil = computed(() => {
  const { x, y, width, height } = view.value
  const { zoom, ...at } = camera.value
  const [across, down] = [surface.dimensions.value.width / zoom, surface.dimensions.value.height / zoom]
  // Past its ends too: the picture keeps its form in a minimap of another.
  const more = width + height
  return `M${x - more} ${y - more}h${width + 2 * more}v${height + 2 * more}h${-width - 2 * more}zM${-at.x / zoom} ${-at.y / zoom}h${across}v${down}h${-across}z`
})

const svg = useTemplateRef<SVGSVGElement>('svg')
/** Where the mouse or the first finger was last, while it is down. */
const held = ref<{ x: number; y: number }>()
const place = ({ clientX, clientY }: { clientX: number; clientY: number }) => ({ x: clientX, y: clientY })
function drag(to: { x: number; y: number }) {
  if (!held.value) return
  const by = { x: to.x - held.value.x, y: to.y - held.value.y }
  held.value = to
  void surface.setViewport(minimapDragged(camera.value, by, scale.value))
}
useEventListener(svg, 'mousedown', (event: MouseEvent) => event.button === 0 && !event.ctrlKey && (held.value = place(event)))
useEventListener(window, 'mousemove', (event: MouseEvent) => drag(place(event)))
useEventListener(window, 'mouseup', () => (held.value = undefined))
useEventListener(svg, 'touchstart', (event: TouchEvent) => (held.value = place(event.touches[0]!)), { passive: true })
useEventListener(svg, 'touchmove', (event: TouchEvent) => drag(place(event.touches[0]!)), { passive: true })
useEventListener(svg, ['touchend', 'touchcancel'], (event: TouchEvent) => (held.value = event.touches[0] && place(event.touches[0])), { passive: true })

const mac = /mac/i.test(navigator.userAgent)
useEventListener(
  svg,
  'wheel',
  (event: WheelEvent) => {
    event.preventDefault()
    const turn = { at: place(event), x: event.deltaX, y: event.deltaY, mode: event.deltaMode, ctrl: event.ctrlKey, mac, minimap: true }
    void surface.setViewport(wheeled(camera.value, turn, surface.dimensions.value, { min: surface.minZoom.value, max: surface.maxZoom.value }))
  },
  { passive: false },
)
</script>

<template>
  <CanvasPanel :position="position" class="vue-flow__minimap">
    <svg ref="svg" class="vue-flow__minimap-svg touch-none" role="img" :aria-label="ariaLabel" :width="width" :height="height" :viewBox="`${view.x} ${view.y} ${view.width} ${view.height}`">
      <MinimapCards><template #default="card"><slot name="node-object" v-bind="card" /></template></MinimapCards>
      <path class="vue-flow__minimap-mask pointer-events-none" :d="veil" fill-rule="evenodd" />
    </svg>
  </CanvasPanel>
</template>
