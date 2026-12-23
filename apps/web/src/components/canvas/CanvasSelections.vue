<script setup lang="ts">
import { computed } from 'vue'
import { selectionsShown } from '../../collab/selection'
import type { Sharing } from '../../collab/sharing'
import { CARD } from './geometry'
import { useCanvasSurface, viewOf } from './surface'

// What the others have selected (J134): each card one of them has selected on this diagram is
// marked in their colour, with their name, as their pointer is (CanvasPointers.vue). One's own
// selection is the editor's as ever. A selection is the reader's own state, no change.
const props = defineProps<{
  sharing: Sharing
  /** The diagram that is open here: a selection on another one is not shown. */
  view: string
}>()

const surface = useCanvasSurface()
const viewport = viewOf(surface)
const { getNodes } = surface

const shown = computed(() => {
  const { x, y, zoom } = viewport.value
  const nodes = new Map(getNodes.value.filter((node) => !node.hidden).map((node) => [node.id, node]))
  const marks = selectionsShown(props.sharing.people.value, props.sharing.selections.value, props.sharing.you.value, props.view, (card) => nodes.has(card))
  return marks.map(({ person, card }) => {
    const node = nodes.get(card)!
    const width = typeof node.width === 'number' ? node.width : (node.measured?.width ?? CARD.width)
    const height = typeof node.height === 'number' ? node.height : (node.measured?.height ?? CARD.height)
    const { name: written } = (node.data ?? {}) as { name?: unknown }
    const name = typeof written === 'string' ? written : card
    return { key: `${person.id}:${card}`, person, name, left: node.position.x * zoom + x, top: node.position.y * zoom + y, width: width * zoom, height: height * zoom }
  })
})
</script>

<template>
  <!-- Over the cards and under the pointers; it takes no click. -->
  <div class="pointer-events-none absolute inset-0 z-3 overflow-hidden">
    <div
      v-for="mark in shown"
      :key="mark.key"
      role="img"
      :aria-label="`Selected by ${mark.person.name}: ${mark.name}`"
      class="peer-selection absolute top-0 left-0"
      :style="{ transform: `translate(${mark.left - 4}px, ${mark.top - 4}px)`, width: `${mark.width + 8}px`, height: `${mark.height + 8}px`, '--colour': `var(--line-${mark.person.colour})`, '--zoom': viewport.zoom }"
    >
      <span aria-hidden="true" class="peer-selection-name absolute -top-5 left-1 max-w-40 truncate rounded-md px-1.5 py-0.5 text-[11px] leading-tight font-medium whitespace-nowrap">{{ mark.person.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.peer-selection {
  border: 2px solid var(--colour);
  /* The card's corner as the zoom draws it, and the 4 px the ring stands off it. */
  border-radius: calc(var(--radius-xl) * var(--zoom, 1) + 4px);
  transition:
    transform 80ms linear,
    width 80ms linear,
    height 80ms linear;
}

.peer-selection-name {
  background: var(--colour);
  color: var(--background);
}

@media (prefers-reduced-motion: reduce) {
  .peer-selection {
    transition: none;
  }
}
</style>
