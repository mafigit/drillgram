<script setup lang="ts">
import { useCanvasSurface } from './surface'

// The cards in the minimap (CanvasMinimap.vue): a component of their own, so that a step of a pan,
// which changes only what the minimap shows, does not go over every card.
defineSlots<{ default(card: { id: string; selected: boolean; position: { x: number; y: number }; dimensions: { width: number; height: number } }): unknown }>()
const { getNodes } = useCanvasSurface()
</script>

<template>
  <template v-for="{ id, selected, position, width, height } in getNodes" :key="id">
    <slot :id="id" :selected="selected ?? false" :position="position" :dimensions="{ width: Number(width ?? 0), height: Number(height ?? 0) }" />
  </template>
</template>
