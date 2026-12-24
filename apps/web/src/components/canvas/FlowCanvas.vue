<script setup lang="ts">
import { computed, markRaw, toRef, watch } from 'vue'
import { Background, EdgeLabelRenderer, Panel, VueFlow, setupVueFlow, storeToRefs, useVueFlow, useVueFlowStore } from '@xyflow/vue'
import type { Connection, EdgeChange, NodeDragEvent, NodeMouseEvent } from '@xyflow/vue'
import { sameData } from '../../lib/sameData'
import { SNAP_GRID } from '../../session/places'
import ConnectionEdge from './ConnectionEdge.vue'
import FlowCard from './FlowCard.vue'
import { ALSO_SELECT, CARD_KEYS } from './editorCanvas'
import type { CanvasGiven, CanvasTold } from './editorCanvas'
import { useInPieces } from './inPieces'
import { provideSurface } from './surface'
import type { ConnectionEdge as Line, ObjectNode as Card } from './types'

// Vue Flow as a canvas of the editor's (editorCanvas.ts, #119): it owns pan, zoom, selection and
// dragging, and draws cards and lines as components of ours. What it does not know of a diagram,
// the frames, the layers of a sequence, the marks of a drag, comes in `over` and `under` and goes
// with the camera; what stands on the canvas comes in the slot.
const props = defineProps<CanvasGiven>()
const emit = defineEmits<CanvasTold>()

const nodeTypes = { object: markRaw(FlowCard) }
const edgeTypes = { connection: markRaw(ConnectionEdge) }

setupVueFlow()
const flow = useVueFlow()
const { transform, dimensions, vueFlowRef: root, ...store } = storeToRefs(useVueFlowStore())
/** The cards where they are to be: Vue Flow itself is given them in pieces, and a camera that asked it would show where some were. */
const byId = computed(() => new Map(props.nodes.map((card) => [card.id, card])))
provideSurface({
  root,
  transform,
  dimensions,
  minZoom: store.minZoom,
  maxZoom: store.maxZoom,
  getNodes: toRef(props, 'nodes'),
  getNode: (id) => byId.value.get(id),
  setViewport: flow.setViewport,
  setCenter: flow.setCenter,
  zoomIn: () => flow.zoomIn(),
  zoomOut: () => flow.zoomOut(),
  fitView: flow.fitView,
  panel: Panel,
})
/** Whether some of the room all these cards take together is in sight. */
function inSight(...cards: Card[]) {
  const [x, y, zoom] = transform.value
  const { width: wide, height: high } = dimensions.value
  const [left, top] = [Math.min(...cards.map(({ position }) => position.x)), Math.min(...cards.map(({ position }) => position.y))]
  const [right, bottom] = [Math.max(...cards.map(({ position, width }) => position.x + Number(width))), Math.max(...cards.map(({ position, height }) => position.y + Number(height)))]
  return cards.length > 0 && left * zoom + x < wide && top * zoom + y < high && right * zoom + x > 0 && bottom * zoom + y > 0
}
const cards = useInPieces(() => props.nodes, {
  inSight: (card, was) => inSight(card) || inSight(was),
  moved: ({ position: { x, y }, width, height }: Card, was) => x !== was.position.x || y !== was.position.y || width !== was.width || height !== was.height,
})
const lines = useInPieces(() => props.edges, {
  // Between its two cards: one that is led around others is a little outside at most.
  inSight: ({ source, target }: Line) => inSight(...[source, target].flatMap((id) => byId.value.get(id) ?? [])),
  // By what they say: lines that are laid anew where they were are other objects.
  moved: ({ data }: Line, was) => !sameData([data?.route, data?.labelAt], [was.data?.route, was.data?.labelAt]),
  // Those of a card that is selected or let go light up, or no longer, and all others fade.
  pressed: ({ data, selected }, was) => data?.flowing !== was.data?.flowing || selected !== was.selected,
})
watch([cards.waits, lines.waits], (all) => emit('waits', all.includes('places') ? 'places' : all.includes('some') ? 'some' : 'nothing'), { flush: 'sync' })

/** What the canvas says of its cards, a selection or a drag: a card that waits to be drawn keeps the state it is to have. */
function onCards(now: Card[]) {
  const waiting = cards.waiting()
  const pressed: string[] = []
  if (waiting.size > 0) {
    now = now.map((card) => {
      const next = waiting.get(card.id)
      if (!next) return card
      if ((next.selected ?? false) === (card.selected ?? false)) return next
      pressed.push(card.id)
      return { ...next, selected: card.selected }
    })
  }
  // Given a piece, Vue Flow says the list it has then: the one the editor has, no news to it.
  if (now.length === props.nodes.length && now.every((card, at) => card === props.nodes[at])) return
  cards.said(now, pressed)
  emit('update:nodes', now)
}

const held = (cards: NodeDragEvent['nodes']) => cards.map(({ id, position: { x, y } }) => ({ id, at: { x, y } }))
const onConnect = ({ source, target }: Connection) => emit('connect', { source, target })
const onDrag = ({ node, nodes }: NodeDragEvent) => emit('held', node.id, held(nodes))
const onDrop = ({ nodes }: NodeDragEvent) => emit('dropped', held(nodes))
function onLines(changes: EdgeChange[]) {
  for (const change of changes) if (change.type === 'select') emit('line', change.id, change.selected)
}
/** The browser's own menu does not open: where there is none of ours, there is none. */
function onMenu(event: MouseEvent | TouchEvent, card?: string) {
  event.preventDefault()
  if ('clientX' in event) emit('menu', { x: event.clientX, y: event.clientY }, card)
}
const onCardMenu = ({ event, node }: NodeMouseEvent) => onMenu(event, node.id)
</script>

<template>
  <VueFlow
    :nodes="cards.drawn.value"
    :edges="lines.drawn.value"
    :node-types="nodeTypes"
    :edge-types="edgeTypes"
    :min-zoom="minZoom"
    :max-zoom="maxZoom"
    pan-on-scroll
    :zoom-on-scroll="false"
    :zoom-on-double-click="false"
    :delete-key-code="null"
    :multi-selection-key-code="several || ALSO_SELECT"
    :edges-focusable="false"
    :aria-label-config="CARD_KEYS"
    snap-to-grid
    :snap-grid="[SNAP_GRID, SNAP_GRID]"
    :nodes-draggable="!still"
    :pro-options="{ hideAttribution: true }"
    @update:nodes="onCards"
    @connect="onConnect"
    @edges-change="onLines"
    @pane-click="emit('ground')"
    @selection-start="emit('band', true)"
    @selection-end="emit('band', false)"
    @pane-context-menu="onMenu"
    @node-context-menu="onCardMenu"
    @node-drag="onDrag"
    @node-drag-stop="onDrop"
  >
    <slot />
    <Background variant="dots" :gap="24" :size="1.5" />
    <template #zoom-pane>
      <slot name="under" />
    </template>
    <!-- The label layer moves and zooms with the diagram, which what lies over it must too. Its own
         wrapper is hidden: only what is teleported shows. -->
    <div class="hidden">
      <EdgeLabelRenderer>
        <slot name="over" />
      </EdgeLabelRenderer>
    </div>
  </VueFlow>
</template>
