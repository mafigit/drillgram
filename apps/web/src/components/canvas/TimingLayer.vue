<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { storeToRefs, useVueFlowStore } from '@xyflow/vue'
import { valuePath } from '@/scene/timingDrawing'
import type { TimedMessage, TimingLayout } from '@drillgram/model'

// A UML timing diagram on the canvas (J115), in the diagram's own measures (inside Vue Flow's
// viewport, as a sequence diagram's layer is, InteractionLayer.vue): each lifeline a band right of
// its card (the cards are Vue Flow's), its state line with the names of its states, or its values
// between crossings; the constraints over the bands, the messages at their times, the time axis
// under all. A state change, a message or a constraint is pressed to select it (Delete deletes
// it); a state change or a message is dragged left or right to another time, with a mouse or a
// finger. Where things stand is `timingLayout`'s.

export type TimingItem = { type: 'stateChange' | 'message' | 'constraint'; id: string }

const props = defineProps<{
  layout: TimingLayout
  /** Each lifeline's name, by its box's id, for what is said of a state change or a message. */
  names: Record<string, string>
  selected?: TimingItem
  locked?: boolean
}>()
const emit = defineEmits<{
  select: [item: TimingItem | undefined]
  moveStateChange: [id: string, at: number]
  moveMessage: [id: string, at: number]
}>()

/** The canvas's zoom: a drag moves the screen this many times more than the diagram. */
const { transform } = storeToRefs(useVueFlowStore())

const nameOf = (id: string) => props.names[id] ?? id
const isSelected = (type: TimingItem['type'], id: string) => props.selected?.type === type && props.selected.id === id
const ARROW = 8
/** A message's line and head in its own box, and its label beside it. */
const drawnMessages = computed(() =>
  props.layout.messages.map((m) => {
    const xs = m.points.map((p) => p.x)
    const ys = m.points.map((p) => p.y)
    const line = { x: Math.min(...xs) - 5, y: Math.min(...ys) - 5, width: Math.max(...xs) - Math.min(...xs) + 10, height: Math.max(...ys) - Math.min(...ys) + 10 }
    const local = m.points.map((p) => ({ x: p.x - line.x, y: p.y - line.y }))
    const tip = local.at(-1)!
    const from = local.at(-2)!
    // The head points the way the last stretch goes.
    const dx = Math.sign(tip.x - from.x)
    const dy = Math.sign(tip.y - from.y)
    const head = dy !== 0 ? `M${tip.x - 4} ${tip.y - dy * ARROW}L${tip.x} ${tip.y}L${tip.x + 4} ${tip.y - dy * ARROW}` : `M${tip.x - dx * ARROW} ${tip.y - 4}L${tip.x} ${tip.y}L${tip.x - dx * ARROW} ${tip.y + 4}`
    const box = {
      x: Math.min(line.x, m.labelBox.x),
      y: Math.min(line.y, m.labelBox.y),
      right: Math.max(line.x + line.width, m.labelBox.x + m.labelBox.width),
      bottom: Math.max(line.y + line.height, m.labelBox.y + m.labelBox.height),
    }
    return {
      message: m,
      box: { x: box.x, y: box.y, width: box.right - box.x, height: box.bottom - box.y },
      line: { ...line, x: line.x - box.x, y: line.y - box.y },
      label: { x: m.labelBox.x - box.x, y: m.labelBox.y - box.y, height: m.labelBox.height },
      path: `M${local.map((p) => `${p.x} ${p.y}`).join('L')}`,
      head,
    }
  }),
)
/** A constraint's box around its text and its bar, and where each stands in it. */
const drawnConstraints = computed(() =>
  props.layout.constraints.map((constraint) => {
    const left = Math.min(constraint.labelBox.x, constraint.x1 - 5)
    const right = Math.max(constraint.labelBox.x + constraint.labelBox.width, constraint.x2 + 5)
    const top = constraint.labelBox.y
    return {
      constraint,
      box: { x: left, y: top, width: right - left, height: constraint.y + 4 - top },
      label: { x: constraint.labelBox.x - left },
      line: { x: constraint.x1 - left, y: constraint.y - top - 4, width: constraint.x2 - constraint.x1 },
    }
  }),
)
const DASHED = new Set(['reply', 'create'])
const said = (m: TimedMessage) => `${nameOf(m.from)} to ${nameOf(m.to)}: ${m.text}`

// Dragging a state change or a message: how far it has gone, in the diagram's pixels; let go, it
// lands on the nearest tick (a step of the axis).
const dragging = ref<{ type: 'stateChange' | 'message'; id: string; at: number; startX: number; by: number }>()
/** A move of less than this is a press, which selects. */
const STILL = 4
function startDrag(type: 'stateChange' | 'message', id: string, at: number, clientX: number) {
  dragging.value = { type, id, at, startX: clientX, by: 0 }
}
function dragTo(clientX: number) {
  if (dragging.value) dragging.value = { ...dragging.value, by: (clientX - dragging.value.startX) / (transform.value[2] || 1) }
}
function endDrag() {
  const drag = dragging.value
  dragging.value = undefined
  if (!drag) return
  if (Math.abs(drag.by) < STILL) return emit('select', { type: drag.type, id: drag.id })
  const { unit, step } = props.layout.scale
  const at = Math.max(0, Math.round((drag.at + drag.by / unit) / step) * step)
  if (at === drag.at) return
  if (drag.type === 'stateChange') emit('moveStateChange', drag.id, at)
  else emit('moveMessage', drag.id, at)
}
/** How far a dragged thing is drawn from where it stands. */
const shift = (type: 'stateChange' | 'message', id: string) => (dragging.value?.type === type && dragging.value.id === id ? dragging.value.by : 0)

function onMouseDown(event: MouseEvent, type: 'stateChange' | 'message', id: string, at: number) {
  if (event.button !== 0) return
  event.stopPropagation()
  if (props.locked) return emit('select', { type, id })
  startDrag(type, id, at, event.clientX)
  const move = (e: MouseEvent) => dragTo(e.clientX)
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    endDrag()
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

// A finger: the same, from touch events (a tap is a press; the mouse events a browser makes of it are not waited for).
let untouch: (() => void) | undefined
function onTouchStart(event: TouchEvent, type: 'stateChange' | 'message', id: string, at: number) {
  const touch = event.touches[0]
  if (!touch || event.touches.length > 1) return
  event.stopPropagation()
  if (props.locked) return emit('select', { type, id })
  startDrag(type, id, at, touch.clientX)
  const move = (e: TouchEvent) => {
    const now = e.touches[0]
    if (now) dragTo(now.clientX)
    if (e.cancelable) e.preventDefault()
  }
  const end = (e: TouchEvent) => {
    const last = e.changedTouches[0]
    if (last) dragTo(last.clientX)
    if (e.cancelable) e.preventDefault()
    untouch?.()
    endDrag()
  }
  untouch = () => {
    window.removeEventListener('touchmove', move)
    window.removeEventListener('touchend', end)
    window.removeEventListener('touchcancel', end)
    untouch = undefined
  }
  window.addEventListener('touchmove', move, { passive: false })
  window.addEventListener('touchend', end)
  window.addEventListener('touchcancel', end)
}
onBeforeUnmount(() => untouch?.())

/** A band's line in its own box. */
const bandPath = (points: { x: number; y: number }[], box: { x: number; y: number }) => (points.length > 1 ? `M${points.map((p) => `${p.x - box.x} ${p.y - box.y}`).join('L')}` : '')
const POINT = 12
</script>

<template>
  <!-- The bands: a frame each, the names of its states at their levels, its state line or its values. -->
  <div
    v-for="band in layout.bands"
    :key="band.id"
    data-testid="timeline"
    :data-style="band.style"
    :data-name="nameOf(band.id)"
    class="timing-band pointer-events-none absolute top-0 left-0"
    :style="{ transform: `translate(${band.box.x}px, ${band.box.y}px)`, width: `${band.box.width}px`, height: `${band.box.height}px` }"
  >
    <svg class="absolute inset-0 overflow-visible" :width="band.box.width" :height="band.box.height" aria-hidden="true">
      <path
        v-for="level in band.levels"
        :key="`level-${level.state}`"
        class="timing-level"
        :d="`M${layout.axis.x1 - band.box.x} ${level.y - band.box.y}H${layout.axis.x2 - band.box.x}`"
      />
      <path v-if="band.points.length > 1" class="timing-line" :d="bandPath(band.points, band.box)" />
      <path
        v-for="(value, i) in band.values"
        :key="`value-${i}`"
        class="timing-value"
        :d="valuePath({ ...value, x1: value.x1 - band.box.x, x2: value.x2 - band.box.x, y: value.y - band.box.y })"
      />
    </svg>
    <p
      v-for="level in band.levels"
      :key="level.state"
      data-testid="state-name"
      class="text-muted-foreground absolute text-xs leading-4 whitespace-nowrap"
      :style="{ left: `${level.labelBox.x - band.box.x}px`, top: `${level.labelBox.y - band.box.y}px` }"
    >{{ level.state }}</p>
    <p
      v-for="(value, i) in band.values"
      :key="`text-${i}`"
      data-testid="timeline-value"
      class="absolute text-xs leading-4 whitespace-nowrap"
      :style="{ left: `${value.labelBox.x - band.box.x}px`, top: `${value.labelBox.y - band.box.y}px` }"
    >{{ value.state }}</p>
  </div>
  <!-- The constraints over the bands: a bar from its first time to its last, its text over it. -->
  <div
    v-for="{ constraint, box, label, line } in drawnConstraints"
    :key="constraint.id"
    data-testid="time-constraint"
    role="button"
    tabindex="0"
    class="timing-constraint nodrag nopan pointer-events-auto absolute top-0 left-0 cursor-pointer"
    :aria-label="`Constraint ${constraint.text} of ${nameOf(constraint.lifeline)}`"
    :aria-pressed="isSelected('constraint', constraint.id)"
    :style="{ transform: `translate(${box.x}px, ${box.y}px)`, width: `${box.width}px`, height: `${box.height}px` }"
    @mousedown.stop
    @touchstart.stop
    @click.stop="emit('select', { type: 'constraint', id: constraint.id })"
    @keydown.enter.prevent="emit('select', { type: 'constraint', id: constraint.id })"
  >
    <p
      class="absolute text-xs leading-4 whitespace-nowrap"
      :style="{ left: `${label.x}px`, top: '0px' }"
    >{{ constraint.text }}</p>
    <svg
      data-testid="time-constraint-line"
      class="absolute overflow-visible"
      :style="{ left: `${line.x}px`, top: `${line.y}px` }"
      :width="Math.max(line.width, 0.01)"
      height="8"
      aria-hidden="true"
    >
      <path v-if="line.width > 0" :d="`M0 4H${line.width}M0 0V8M${line.width} 0V8`" stroke="currentColor" stroke-width="1.2" />
      <path v-else d="M-4 0L0 4L4 0" stroke="currentColor" stroke-width="1.2" fill="none" />
    </svg>
  </div>
  <!-- The time axis under the bands, a tick and its time at each step. -->
  <div data-testid="time-axis" class="text-muted-foreground pointer-events-none absolute top-0 left-0" :style="{ transform: `translate(${layout.axis.x1}px, ${layout.axis.y}px)` }">
    <svg class="absolute overflow-visible" :width="layout.axis.x2 - layout.axis.x1" height="6" aria-hidden="true">
      <path :d="`M0 0H${layout.axis.x2 - layout.axis.x1}`" stroke="currentColor" stroke-width="1.2" />
      <path v-for="tick in layout.axis.ticks" :key="tick.label" :d="`M${tick.x - layout.axis.x1} 0V5`" stroke="currentColor" />
    </svg>
    <p
      v-for="tick in layout.axis.ticks"
      :key="tick.label"
      class="absolute -translate-x-1/2 text-[11px] leading-4 tabular-nums"
      :style="{ left: `${tick.x - layout.axis.x1}px`, top: '7px' }"
    >{{ tick.label }}</p>
  </div>
  <!-- The messages at their times: pressed to select, dragged to another time. -->
  <div
    v-for="part in drawnMessages"
    :key="part.message.id"
    data-testid="timing-message"
    role="button"
    tabindex="0"
    class="sequence-message interaction-message nodrag nopan pointer-events-auto absolute top-0 left-0 cursor-grab"
    :class="{ 'cursor-grabbing': dragging?.id === part.message.id }"
    :aria-label="said(part.message)"
    :aria-pressed="isSelected('message', part.message.id)"
    :data-kind="part.message.kind"
    :style="{
      transform: `translate(${part.box.x + shift('message', part.message.id)}px, ${part.box.y}px)`,
      width: `${part.box.width}px`,
      height: `${part.box.height}px`,
    }"
    @mousedown="onMouseDown($event, 'message', part.message.id, part.message.at)"
    @touchstart="onTouchStart($event, 'message', part.message.id, part.message.at)"
    @click.stop
    @keydown.enter.prevent="emit('select', { type: 'message', id: part.message.id })"
  >
    <p
      class="vue-flow__edge-text sequence-label absolute rounded px-1.5 py-0.5 whitespace-nowrap"
      :style="{ left: `${part.label.x}px`, top: `${part.label.y}px`, height: `${part.label.height}px` }"
    >{{ part.message.text }}</p>
    <svg
      data-testid="timing-message-line"
      class="sequence-line absolute overflow-visible"
      :style="{ left: `${part.line.x}px`, top: `${part.line.y}px` }"
      :width="part.line.width"
      :height="part.line.height"
      aria-hidden="true"
    >
      <path :d="part.path" stroke="currentColor" stroke-width="1.5" fill="none" :stroke-dasharray="DASHED.has(part.message.kind) ? '6 4' : undefined" />
      <path :d="part.head" stroke="currentColor" stroke-width="1.5" fill="none" />
    </svg>
  </div>
  <!-- The state changes: a point each where the line changes, pressed to select, dragged to another time. -->
  <template v-for="band in layout.bands" :key="`changes-${band.id}`">
    <button
      v-for="change in band.changes"
      :key="change.id"
      type="button"
      data-testid="state-change"
      class="timing-change nodrag nopan pointer-events-auto absolute top-0 left-0 cursor-grab rounded-full"
      :class="{ 'cursor-grabbing': dragging?.id === change.id }"
      :aria-label="`State ${change.state} of ${nameOf(band.id)} at ${change.at}`"
      :aria-pressed="isSelected('stateChange', change.id)"
      :style="{ transform: `translate(${change.x - POINT / 2 + shift('stateChange', change.id)}px, ${change.y - POINT / 2}px)`, width: `${POINT}px`, height: `${POINT}px` }"
      @mousedown="onMouseDown($event, 'stateChange', change.id, change.at)"
      @touchstart="onTouchStart($event, 'stateChange', change.id, change.at)"
      @click.stop
      @keydown.enter.prevent="emit('select', { type: 'stateChange', id: change.id })"
    />
  </template>
</template>
