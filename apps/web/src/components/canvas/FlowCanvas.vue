<script setup lang="ts">
import { markRaw } from 'vue'
import { Background, EdgeLabelRenderer, VueFlow } from '@xyflow/vue'
import type { Connection, EdgeChange, NodeDragEvent, NodeMouseEvent } from '@xyflow/vue'
import { SNAP_GRID } from '../../session/places'
import ConnectionEdge from './ConnectionEdge.vue'
import ObjectNode from './ObjectNode.vue'
import { ALSO_SELECT, CARD_KEYS } from './editorCanvas'
import type { CanvasGiven, CanvasTold } from './editorCanvas'

// Vue Flow as a canvas of the editor's (editorCanvas.ts, #119): it owns pan, zoom, selection and
// dragging, and draws cards and lines as components of ours. What it does not know of a diagram,
// the frames, the layers of a sequence, the marks of a drag, comes in `over` and `under` and goes
// with the camera; what stands on the canvas comes in the slot.
defineProps<CanvasGiven>()
const emit = defineEmits<CanvasTold>()

const nodeTypes = { object: markRaw(ObjectNode) }
const edgeTypes = { connection: markRaw(ConnectionEdge) }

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
    :nodes="nodes"
    :edges="edges"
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
    :nodes-draggable="!frozen && !still"
    :nodes-connectable="!frozen"
    :pro-options="{ hideAttribution: true }"
    @update:nodes="(now) => emit('update:nodes', now)"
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
