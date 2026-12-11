<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useElementSize } from '@vueuse/core'
import { LoaderCircleIcon, LocateIcon, MaximizeIcon } from '@lucide/vue'
import type { ElementKind, ModelGraph } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { showError } from '../composables/useErrors'
import { useBusy } from '../composables/useBusy'
import { KIND_ICON, KIND_LABEL, cardType } from './canvas/kinds'
import { textWidth } from './canvas/labelSize'
import { GRAPH_EDGE_LOOK, GRAPH_FONT, graphEdgeEnds, graphNodeSize, graphSvg } from '../export/graphSvg'
import type { GraphPicture } from '../export/graphSvg'
import { fileName, measurer, pngOfSvg, save } from '../export/download'
import { layoutGraphInBackground } from '../lib/graphLayout'

// The whole model as a force-directed graph (J98; the book, ch. 12: alternative visualisations).
// Read-only. Every box a node, every connection an arrow, each part linked to its box and what is
// deployed to its node. A press puts a node and its neighbours in focus; a double-click, or the
// button, opens the box on its diagram. The places come from a seeded simulation in a worker.

const props = defineProps<{
  /** The workspace's name: the picture's title and the files' names. */
  name: string
  graph: ModelGraph
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ show: [id: string] }>()

const nodes = computed(() =>
  props.graph.nodes.map((node) => {
    const type = cardType({ kind: node.kind, external: node.external === true, technology: node.technology }) || KIND_LABEL[node.kind]
    return { ...node, type, ...graphNodeSize({ name: node.name, type }, textWidth) }
  }),
)
const nameOf = (id: string) => props.graph.nodes.find((node) => node.id === id)?.name ?? id
const edgeLabel = (edge: ModelGraph['edges'][number]) =>
  edge.type === 'connection' ? [edge.label, edge.technology && `[${edge.technology}]`].filter(Boolean).join(' ') : ''

/** How long each kind of edge likes to be between its boxes, in px. */
const LINK_LENGTH: Record<ModelGraph['edges'][number]['type'], number> = { connection: 100, partOf: 40, deployedIn: 60 }

/** Where the simulation put each node's middle; none while it runs. */
const places = shallowRef<Record<string, { x: number; y: number }>>()
const laying = ref(false)

const placed = computed(() => {
  const at = places.value
  if (!at) return []
  return nodes.value.flatMap((node) => (at[node.id] ? [{ ...node, ...at[node.id]! }] : []))
})
const byId = computed(() => new Map(placed.value.map((node) => [node.id, node])))
const box = (node: { x: number; y: number; width: number; height: number }) => node
const lines = computed(() =>
  props.graph.edges.flatMap((edge, i) => {
    const from = byId.value.get(edge.from)
    const to = byId.value.get(edge.to)
    if (!from || !to) return []
    const ends = graphEdgeEnds(box(from), box(to))
    return [{ key: `${edge.type} ${i}`, edge, label: edgeLabel(edge), ...ends, path: `M${ends.x1} ${ends.y1}L${ends.x2} ${ends.y2}` }]
  }),
)

// Focus: the node pressed last and its neighbours, along any edge.
const picked = ref<string>()
const neighbours = computed(() => {
  const near = new Set<string>()
  if (picked.value === undefined) return near
  for (const edge of props.graph.edges) {
    if (edge.from === picked.value) near.add(edge.to)
    if (edge.to === picked.value) near.add(edge.from)
  }
  return near
})
function focusOf(id: string): 'picked' | 'neighbour' | 'faded' | undefined {
  if (picked.value === undefined) return undefined
  if (id === picked.value) return 'picked'
  return neighbours.value.has(id) ? 'neighbour' : 'faded'
}
const lineFaded = (edge: { from: string; to: string }) => picked.value !== undefined && edge.from !== picked.value && edge.to !== picked.value

function show(id: string) {
  open.value = false
  emit('show', id)
}

// Pan and zoom: the wheel zooms round the pointer, a drag on the empty graph pans.
const area = ref<HTMLElement>()
const size = useElementSize(area)
const view = ref({ x: 0, y: 0, k: 1 })
/** The graph was zoomed or panned by hand: a new size of the dialog leaves it where it is. */
let moved = false
function fitAll() {
  moved = false
  const all = placed.value
  const width = size.width.value || 800
  const height = size.height.value || 500
  if (all.length === 0) return (view.value = { x: width / 2, y: height / 2, k: 1 })
  const left = Math.min(...all.map((n) => n.x - n.width / 2))
  const right = Math.max(...all.map((n) => n.x + n.width / 2))
  const top = Math.min(...all.map((n) => n.y - n.height / 2))
  const bottom = Math.max(...all.map((n) => n.y + n.height / 2))
  const k = Math.min(1, (width - 48) / Math.max(1, right - left), (height - 48) / Math.max(1, bottom - top))
  view.value = { k, x: width / 2 - ((left + right) / 2) * k, y: height / 2 - ((top + bottom) / 2) * k }
}
function zoom(event: WheelEvent) {
  const bounds = area.value?.getBoundingClientRect()
  if (!bounds) return
  const { x, y, k } = view.value
  const to = Math.min(3, Math.max(0.1, k * Math.exp(-event.deltaY / 500)))
  const px = event.clientX - bounds.left
  const py = event.clientY - bounds.top
  moved = true
  view.value = { k: to, x: px - ((px - x) / k) * to, y: py - ((py - y) / k) * to }
}
// One finger or the mouse pans; two fingers pinch, round the point between them.
const pointers = new Map<number, { x: number; y: number }>()
let panning: { x: number; y: number; from: { x: number; y: number } } | undefined
let pinching: { distance: number; view: { x: number; y: number; k: number } } | undefined
function startPan(event: PointerEvent) {
  if ((event.target as Element).closest('[data-testid="graph-node"]')) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
  if (pointers.size === 2) {
    const [p, q] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]
    pinching = { distance: Math.hypot(p.x - q.x, p.y - q.y) || 1, view: { ...view.value } }
    panning = undefined
  } else panning = { x: event.clientX, y: event.clientY, from: { x: view.value.x, y: view.value.y } }
}
function pan(event: PointerEvent) {
  if (!pointers.has(event.pointerId)) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pinching && pointers.size === 2) {
    const bounds = area.value?.getBoundingClientRect()
    const [p, q] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]
    if (!bounds) return
    const { x, y, k } = pinching.view
    const to = Math.min(3, Math.max(0.1, (k * Math.hypot(p.x - q.x, p.y - q.y)) / pinching.distance))
    const mx = (p.x + q.x) / 2 - bounds.left
    const my = (p.y + q.y) / 2 - bounds.top
    moved = true
    view.value = { k: to, x: mx - ((mx - x) / k) * to, y: my - ((my - y) / k) * to }
    return
  }
  if (!panning) return
  moved = true
  view.value = { ...view.value, x: panning.from.x + event.clientX - panning.x, y: panning.from.y + event.clientY - panning.y }
}
function endPan(event: PointerEvent) {
  // A press on the empty graph without a drag takes the focus away.
  if (panning && pointers.size === 1 && Math.hypot(event.clientX - panning.x, event.clientY - panning.y) < 3) picked.value = undefined
  pointers.delete(event.pointerId)
  pinching = undefined
  panning = undefined
}

const kindsShown = computed(() => [...new Set(props.graph.nodes.map((node) => node.kind))] as ElementKind[])
const edgeKinds = computed(() => (['connection', 'partOf', 'deployedIn'] as const).filter((type) => props.graph.edges.some((edge) => edge.type === type)))

// Shown whole when the dialog has its size, and again when it changes, until zoomed or panned by hand.
watch([size.width, size.height], () => places.value && !moved && fitAll())

// Laid out each time the graph opens, in a worker: the same model gives the same places.
watch(
  [open, () => props.graph],
  async ([shown]) => {
    places.value = undefined
    picked.value = undefined
    if (!shown) return
    laying.value = true
    const asked = props.graph
    try {
      // Each node as large as its box; a part sits close to its box and what is deployed near its
      // node, so a box and its parts draw as one cluster.
      const sized = new Map(nodes.value.map((node) => [node.id, node]))
      const found = await layoutGraphInBackground({
        nodes: asked.nodes.map(({ id }) => ({ id, width: sized.get(id)?.width, height: sized.get(id)?.height })),
        links: asked.edges.map((edge) => ({ from: edge.from, to: edge.to, length: LINK_LENGTH[edge.type] })),
        seed: 1,
      })
      if (asked !== props.graph || !open.value) return
      places.value = found
      fitAll()
    } catch (error) {
      console.warn('The graph could not be laid out:', error)
      showError('The graph of the model could not be laid out. Close it and open it again.')
    } finally {
      laying.value = false
    }
  },
  { immediate: true },
)

// Export: the picture as it is laid out, or the model as nodes and edges for a graph database.
const exporting = useBusy()
const exportingAs = ref<string>()
const title = computed(() => `${props.name}: model graph`)
function picture(): GraphPicture {
  return {
    title: title.value,
    nodes: placed.value.map(({ id, x, y, name, type, kind, external }) => ({ id, x, y, name, type, kind, external: external === true })),
    edges: props.graph.edges.map((edge) => ({ type: edge.type, from: edge.from, to: edge.to, ...(edgeLabel(edge) && { label: edgeLabel(edge) }) })),
  }
}
function exportAs(format: 'SVG' | 'PNG' | 'JSON') {
  exportingAs.value = format
  void exporting.run(async () => {
    try {
      const named = `${props.name} graph`
      if (format === 'JSON') {
        const text = `${JSON.stringify({ name: props.name, nodes: props.graph.nodes, edges: props.graph.edges }, null, 2)}\n`
        return save(new Blob([text], { type: 'application/json' }), fileName(named, 'viewer'))
      }
      const svg = graphSvg(picture(), { measure: await measurer() })
      if (format === 'SVG') save(new Blob([svg], { type: 'image/svg+xml' }), fileName(named, 'svg'))
      else save(await pngOfSvg(svg), fileName(named, 'png'))
    } catch (error) {
      console.warn('The graph could not be exported:', error)
      showError(`The ${format} file of the graph could not be made. Try again.`)
    } finally {
      exportingAs.value = undefined
    }
  })
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[92vh] flex-col sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>Model graph</DialogTitle>
        <DialogDescription>
          Every box and connection of the model, laid out by their links. Press a box to see its neighbours, double-click it to open it on its diagram. Read-only.
        </DialogDescription>
      </DialogHeader>
      <div
        ref="area"
        data-testid="graph-canvas"
        class="bg-background relative h-[60vh] min-h-64 touch-none overflow-hidden rounded-lg border select-none"
        :aria-busy="laying"
        @wheel.prevent="zoom"
        @pointerdown="startPan"
        @pointermove="pan"
        @pointerup="endPan"
        @pointercancel="endPan"
      >
        <p v-if="laying" class="text-muted-foreground absolute inset-0 grid place-items-center text-sm">
          <span class="flex items-center gap-2"><LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" /> Laying out the graph…</span>
        </p>
        <p v-else-if="graph.nodes.length === 0" class="text-muted-foreground absolute inset-0 grid place-items-center text-sm">No boxes in the model yet.</p>
        <svg class="size-full" role="group" aria-label="Graph">
          <defs>
            <marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--muted-foreground)" />
            </marker>
          </defs>
          <g data-testid="graph-viewport" :transform="`translate(${view.x} ${view.y}) scale(${view.k})`">
            <template v-for="line in lines" :key="line.key">
              <g
                v-if="line.edge.type === 'connection'"
                data-testid="graph-edge"
                class="graph-edge"
                :class="{ 'is-faded': lineFaded(line.edge) }"
                :aria-label="`${nameOf(line.edge.from)} to ${nameOf(line.edge.to)}${line.label ? `: ${line.label}` : ''}`"
              >
                <title>{{ line.label || `${nameOf(line.edge.from)} to ${nameOf(line.edge.to)}` }}</title>
                <!-- A wider line no one sees, so the label shows on hover without aiming at a hair. -->
                <path :d="line.path" stroke="transparent" stroke-width="10" fill="none" />
                <path :d="line.path" stroke="var(--muted-foreground)" :stroke-width="GRAPH_EDGE_LOOK.connection.width" fill="none" marker-end="url(#graph-arrow)" />
              </g>
              <path
                v-else
                :data-testid="line.edge.type === 'partOf' ? 'graph-part' : 'graph-deployed'"
                class="graph-edge"
                :class="{ 'is-faded': lineFaded(line.edge) }"
                :d="line.path"
                stroke="var(--muted-foreground)"
                stroke-opacity="0.7"
                :stroke-width="GRAPH_EDGE_LOOK[line.edge.type].width"
                :stroke-dasharray="GRAPH_EDGE_LOOK[line.edge.type].dashes"
                fill="none"
              />
            </template>
            <g
              v-for="node in placed"
              :key="node.id"
              data-testid="graph-node"
              role="button"
              tabindex="0"
              class="graph-node cursor-pointer outline-none"
              :aria-label="`${node.name} [${node.type}]`"
              :aria-pressed="picked === node.id"
              :data-focus="focusOf(node.id)"
              :transform="`translate(${node.x - node.width / 2} ${node.y - node.height / 2})`"
              @click="picked = node.id"
              @dblclick="show(node.id)"
              @keydown.enter="show(node.id)"
              @keydown.space.prevent="picked = node.id"
            >
              <title>{{ node.description ?? `${node.name} [${node.type}]` }}</title>
              <rect
                class="graph-node-box"
                :width="node.width"
                :height="node.height"
                rx="10"
                :fill="node.external ? 'var(--muted)' : 'var(--card)'"
                :stroke="node.external ? 'var(--muted-foreground)' : `var(--kind-${node.kind})`"
                :stroke-width="picked === node.id ? 3 : 1.5"
                :stroke-dasharray="node.external ? '4 3' : undefined"
              />
              <component :is="KIND_ICON[node.kind]" :x="10" :y="node.height / 2 - 16" :width="16" :height="16" :color="`var(--kind-${node.kind})`" aria-hidden="true" />
              <text x="38" :y="node.height / 2 - 7" dominant-baseline="central" fill="var(--foreground)" :style="{ font: GRAPH_FONT.name }">{{ node.name }}</text>
              <text x="38" :y="node.height / 2 + 9" dominant-baseline="central" fill="var(--muted-foreground)" :style="{ font: GRAPH_FONT.type }">{{ node.type }}</text>
            </g>
          </g>
        </svg>
        <ul aria-label="Graph key" class="bg-popover/90 absolute bottom-2 left-2 flex flex-col gap-1 rounded-lg border px-2.5 py-1.5 text-xs backdrop-blur">
          <li v-for="kind in kindsShown" :key="kind" class="flex items-center gap-2">
            <component :is="KIND_ICON[kind]" class="size-3.5" :style="{ color: `var(--kind-${kind})` }" aria-hidden="true" />
            {{ KIND_LABEL[kind] }}
          </li>
          <li v-for="type in edgeKinds" :key="type" class="flex items-center gap-2">
            <svg class="h-2 w-3.5 shrink-0" viewBox="0 0 14 8" aria-hidden="true">
              <path d="M0 4h13" stroke="var(--muted-foreground)" :stroke-width="GRAPH_EDGE_LOOK[type].width" :stroke-dasharray="GRAPH_EDGE_LOOK[type].dashes" />
            </svg>
            {{ GRAPH_EDGE_LOOK[type].words }}
          </li>
        </ul>
      </div>
      <DialogFooter class="flex-wrap gap-2 sm:justify-between">
        <div class="flex gap-1">
          <Button variant="outline" size="sm" :disabled="picked === undefined" @click="picked !== undefined && show(picked)">
            <LocateIcon aria-hidden="true" />
            Open on its diagram
          </Button>
          <Button variant="ghost" size="sm" aria-label="Fit the graph" title="Show the whole graph" :disabled="laying" @click="fitAll">
            <MaximizeIcon aria-hidden="true" />
            Fit
          </Button>
        </div>
        <div class="flex gap-1">
          <Button
            v-for="format in ['SVG', 'PNG', 'JSON'] as const"
            :key="format"
            variant="ghost"
            size="sm"
            :aria-label="`Export the graph as ${format}`"
            :title="format === 'JSON' ? 'The model as nodes and edges, for a graph database' : `The graph as a picture (${format})`"
            :disabled="exporting.busy.value || laying"
            :aria-busy="exportingAs === format"
            :class="{ 'disabled:opacity-100': exportingAs === format }"
            @click="exportAs(format)"
          >
            <LoaderCircleIcon v-if="exportingAs === format" class="animate-spin" aria-hidden="true" />
            {{ format }}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.graph-node[data-focus='faded'],
.graph-edge.is-faded {
  opacity: 0.2;
}
.graph-node:focus-visible .graph-node-box {
  stroke-width: 3;
}
</style>
