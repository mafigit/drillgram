<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { storeToRefs, useVueFlowStore } from '@xyflow/vue'
import { SELF_MESSAGE } from '@drillgram/model'
import type { InteractionLayout, LaidMessage, SysmlEventMark } from '@drillgram/model'

// A UML sequence diagram on the canvas (J107), in the diagram's own measures (inside Vue Flow's
// viewport, as a flow drawn as a sequence is, J97): the combined fragments under everything, the
// dashed lifelines down from the heads (the cards, which Vue Flow draws and drags), the
// activations on them, and the messages, each an arrow with its label over it. A message is
// pressed to select it (Delete deletes it) and dragged up or down onto another row, with a mouse
// or a finger; a fragment is selected by its label. Where things stand is `interactionLayout`'s.

export type InteractionItem = { type: 'message' | 'fragment'; id: string }

const props = defineProps<{
  layout: InteractionLayout
  /** Each lifeline's name, by its box's id, for what is said of a message. */
  names: Record<string, string>
  selected?: InteractionItem
  locked?: boolean
  /** SysML v2's sequence view (SysML 7/10): the event occurrences its messages start and end at, on their lifelines. */
  events?: readonly SysmlEventMark[]
}>()
const emit = defineEmits<{
  select: [item: InteractionItem | undefined]
  moveMessage: [id: string, position: number]
}>()

/** The canvas's zoom: a drag moves the screen this many times more than the diagram. */
const { transform } = storeToRefs(useVueFlowStore())

const ARROW = 9
const DASHED = new Set(['reply', 'create'])
/** Filled heads for calls; the rest an open arrow. */
const filled = (m: LaidMessage) => m.kind === 'sync' || m.kind === 'destroy'

/** Where each message's parts stand inside its own box: its line, its label. */
const drawn = computed(() =>
  props.layout.messages.map((m) => {
    const self = m.direction === 'self'
    const line = self ? { x: m.x1, y: m.y - 5, width: SELF_MESSAGE.width + 2, height: SELF_MESSAGE.height + 10 } : { x: Math.min(m.x1, m.x2), y: m.y - 5, width: Math.abs(m.x2 - m.x1), height: 10 }
    const left = Math.min(line.x, m.labelBox.x)
    const top = Math.min(line.y, m.labelBox.y)
    const right = Math.max(line.x + line.width, m.labelBox.x + m.labelBox.width)
    const bottom = Math.max(line.y + line.height, m.labelBox.y + m.labelBox.height)
    const w = line.width
    // The path of the line and of its head, in the line's own box.
    const path = self
      ? `M0 5H${SELF_MESSAGE.width}V${5 + SELF_MESSAGE.height}H2`
      : m.direction === 'right'
        ? `M0 5H${w - (filled(m) ? 2 : 1)}`
        : `M${w} 5H${filled(m) ? 2 : 1}`
    const tip = self ? { x: 0, y: 5 + SELF_MESSAGE.height, back: 1 } : m.direction === 'right' ? { x: w, y: 5, back: -1 } : { x: 0, y: 5, back: 1 }
    const head = filled(m)
      ? `M${tip.x + tip.back * ARROW} ${tip.y - 4}L${tip.x} ${tip.y}L${tip.x + tip.back * ARROW} ${tip.y + 4}z`
      : `M${tip.x + tip.back * ARROW} ${tip.y - 4}L${tip.x} ${tip.y}L${tip.x + tip.back * ARROW} ${tip.y + 4}`
    return {
      message: m,
      box: { x: left, y: top, width: right - left, height: bottom - top },
      line: { ...line, x: line.x - left, y: line.y - top },
      label: { ...m.labelBox, x: m.labelBox.x - left, y: m.labelBox.y - top },
      path,
      head,
    }
  }),
)

const isSelected = (type: InteractionItem['type'], id: string) => props.selected?.type === type && props.selected.id === id

// Dragging a message: how far it has gone, in the diagram's pixels; let go, it lands on the row nearest.
const dragging = ref<{ id: string; startY: number; by: number }>()
function startDrag(id: string, clientY: number) {
  if (props.locked) return
  dragging.value = { id, startY: clientY, by: 0 }
}
function dragTo(clientY: number) {
  if (dragging.value) dragging.value = { ...dragging.value, by: (clientY - dragging.value.startY) / (transform.value[2] || 1) }
}
/** A move of less than this is a press, which selects. */
const STILL = 4
function endDrag() {
  const drag = dragging.value
  dragging.value = undefined
  if (!drag) return
  if (Math.abs(drag.by) < STILL) return emit('select', { type: 'message', id: drag.id })
  const rows = props.layout.messages
  const from = rows.findIndex((m) => m.id === drag.id)
  if (from === -1) return
  const at = rows[from]!.y + drag.by
  // The row whose arrow is nearest to where it was let go.
  let to = 0
  rows.forEach((m, i) => {
    if (Math.abs(m.y - at) < Math.abs(rows[to]!.y - at)) to = i
  })
  if (to !== from) emit('moveMessage', drag.id, to)
}

function onMouseDown(event: MouseEvent, id: string) {
  if (event.button !== 0) return
  event.stopPropagation()
  if (props.locked) return emit('select', { type: 'message', id })
  startDrag(id, event.clientY)
  const move = (e: MouseEvent) => dragTo(e.clientY)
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
function onTouchStart(event: TouchEvent, id: string) {
  const touch = event.touches[0]
  if (!touch || event.touches.length > 1) return
  event.stopPropagation()
  if (props.locked) return emit('select', { type: 'message', id })
  startDrag(id, touch.clientY)
  const move = (e: TouchEvent) => {
    const now = e.touches[0]
    if (now) dragTo(now.clientY)
    if (e.cancelable) e.preventDefault()
  }
  const end = (e: TouchEvent) => {
    const last = e.changedTouches[0]
    if (last) dragTo(last.clientY)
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

const said = (m: LaidMessage) => `${props.names[m.from] ?? m.from} to ${props.names[m.to] ?? m.to}: ${m.text}`
</script>

<template>
  <!-- The combined fragments: a frame each, its operator in the corner, its operands parted by dashed lines. -->
  <div
    v-for="fragment in layout.fragments"
    :key="fragment.id"
    data-testid="interaction-fragment"
    :data-selected="isSelected('fragment', fragment.id) ? 'true' : undefined"
    class="interaction-fragment pointer-events-none absolute top-0 left-0"
    :style="{ transform: `translate(${fragment.box.x}px, ${fragment.box.y}px)`, width: `${fragment.box.width}px`, height: `${fragment.box.height}px` }"
  >
    <button
      type="button"
      data-testid="fragment-operator"
      class="interaction-operator nodrag nopan pointer-events-auto absolute top-0 left-0 font-mono text-xs font-semibold"
      :aria-pressed="isSelected('fragment', fragment.id)"
      :aria-label="`Fragment ${fragment.operator}${fragment.text ? ` ${fragment.text}` : ''}`"
      @mousedown.stop
      @touchstart.stop
      @click.stop="emit('select', { type: 'fragment', id: fragment.id })"
    >{{ fragment.operator }}</button>
    <p v-if="fragment.text" class="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm font-medium">{{ fragment.text }}</p>
    <template v-for="(operand, i) in fragment.operands" :key="i">
      <div v-if="i > 0" class="interaction-operand absolute inset-x-0" :style="{ top: `${operand.top - fragment.box.y}px` }" />
      <p
        v-if="operand.guard && operand.guardBox"
        data-testid="fragment-guard"
        class="absolute text-xs whitespace-nowrap"
        :style="{ left: `${operand.guardBox.x - fragment.box.x}px`, top: `${operand.guardBox.y - fragment.box.y}px` }"
      >[{{ operand.guard }}]</p>
    </template>
  </div>
  <!-- The lifelines, dashed, down from their heads; a destroyed one ends in a cross. -->
  <template v-for="line in layout.lifelines" :key="line.id">
    <div
      data-testid="lifeline"
      class="sequence-lifeline pointer-events-none absolute top-0 left-0"
      :style="{ transform: `translate(${line.x}px, ${line.top}px)`, height: `${line.bottom - line.top}px` }"
    />
    <svg
      v-if="line.destroyed"
      data-testid="destroy-mark"
      class="text-foreground pointer-events-none absolute top-0 left-0 overflow-visible"
      width="16"
      height="16"
      :style="{ transform: `translate(${line.x - 8}px, ${line.bottom - 8}px)` }"
      aria-hidden="true"
    >
      <path d="M1 1L15 15M15 1L1 15" stroke="currentColor" stroke-width="2" />
    </svg>
  </template>
  <!-- Activations: from a call to its reply. -->
  <div
    v-for="(bar, i) in layout.activations"
    :key="`${bar.lifeline}-${i}`"
    data-testid="activation"
    class="interaction-activation pointer-events-none absolute top-0 left-0"
    :style="{ transform: `translate(${bar.box.x}px, ${bar.box.y}px)`, width: `${bar.box.width}px`, height: `${bar.box.height}px` }"
  />
  <!-- The messages: an arrow each, its label over it; pressed to select, dragged to another row. -->
  <div
    v-for="part in drawn"
    :key="part.message.id"
    data-testid="interaction-message"
    role="button"
    tabindex="0"
    class="sequence-message interaction-message nodrag nopan pointer-events-auto absolute top-0 left-0 cursor-grab"
    :class="{ 'cursor-grabbing': dragging?.id === part.message.id }"
    :aria-label="said(part.message)"
    :aria-pressed="isSelected('message', part.message.id)"
    :data-kind="part.message.kind"
    :data-direction="part.message.direction"
    :style="{
      transform: `translate(${part.box.x}px, ${part.box.y + (dragging?.id === part.message.id ? dragging.by : 0)}px)`,
      width: `${part.box.width}px`,
      height: `${part.box.height}px`,
    }"
    @mousedown="onMouseDown($event, part.message.id)"
    @touchstart="onTouchStart($event, part.message.id)"
    @click.stop
    @keydown.enter.prevent="emit('select', { type: 'message', id: part.message.id })"
  >
    <p
      data-testid="message-label"
      class="vue-flow__edge-text sequence-label absolute rounded px-1.5 py-0.5 whitespace-nowrap"
      :style="{ left: `${part.label.x}px`, top: `${part.label.y}px`, height: `${part.label.height}px` }"
    >{{ part.message.text }}</p>
    <svg
      data-testid="message-line"
      class="sequence-line absolute overflow-visible"
      :style="{ left: `${part.line.x}px`, top: `${part.line.y}px` }"
      :width="part.line.width"
      :height="part.line.height"
      aria-hidden="true"
    >
      <path :d="part.path" stroke="currentColor" stroke-width="1.5" fill="none" :stroke-dasharray="DASHED.has(part.message.kind) ? '6 4' : undefined" />
      <path :d="part.head" stroke="currentColor" stroke-width="1.5" :fill="filled(part.message) ? 'currentColor' : 'none'" />
    </svg>
  </div>
  <!-- SysML v2's event occurrences (SysML 7/10): a dot on its lifeline where a message starts or
       ends at one, its name beside it; placed on the lifeline as a destroyed one's cross is. One no
       message meets is a dot in its order among the others. -->
  <template v-for="mark in events ?? []" :key="mark.message === undefined ? `${mark.lifeline}:${mark.name}` : `${mark.message}-${mark.end}`">
    <svg
      data-testid="event-occurrence"
      role="img"
      :aria-label="`Event occurrence ${mark.name} of ${names[mark.lifeline] ?? mark.lifeline}`"
      class="text-foreground pointer-events-none absolute top-0 left-0 overflow-visible"
      width="10"
      height="10"
      :style="{ transform: `translate(${mark.x - 5}px, ${mark.y - 5}px)` }"
    >
      <circle cx="5" cy="5" r="4" fill="currentColor" />
    </svg>
    <p
      data-testid="event-name"
      class="text-muted-foreground pointer-events-none absolute top-0 left-0 text-xs whitespace-nowrap"
      :style="{ transform: `translate(${mark.x + 6}px, ${mark.y + 3}px)` }"
      aria-hidden="true"
    >{{ mark.name }}</p>
  </template>
</template>
