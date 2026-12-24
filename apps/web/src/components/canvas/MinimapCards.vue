<script setup lang="ts">
import { computed } from 'vue'
import { mostGo } from './standing'
import { useCanvasSurface } from './surface'

// The cards in the minimap (CanvasMinimap.vue): a component of their own, so that a step of a pan,
// which changes only what the minimap shows, does not go over every card.
defineSlots<{ default(card: { id: string; selected: boolean; position: { x: number; y: number }; dimensions: { width: number; height: number } }): unknown }>()
const { getNodes } = useCanvasSurface()
/** What they stand in: another one where most of them go, with all that stood in it. */
const sheet = computed((before?: { key: number; ids: ReadonlySet<string> }) => ({ key: (before?.key ?? 0) + (before && mostGo(before.ids, getNodes.value) ? 1 : 0), ids: new Set(getNodes.value.map(({ id }) => id)) }))
</script>

<template>
  <g :key="sheet.key">
    <template v-for="{ id, selected, position, width, height } in getNodes" :key="id">
      <slot :id="id" :selected="selected ?? false" :position="position" :dimensions="{ width: Number(width ?? 0), height: Number(height ?? 0) }" />
    </template>
  </g>
</template>
