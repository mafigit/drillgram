<script setup lang="ts">
import { computed } from 'vue'
import { Panel } from '@xyflow/vue'
import type { PanelPosition } from '@xyflow/vue'
import { ownSurface } from './surface'

// A panel at an edge of the canvas: Vue Flow's on its canvas; on another one (surface.ts) the same
// box by the same classes, which the styles and the rules of what lies free (formPlace.ts) go by.
const props = defineProps<{ position: PanelPosition }>()
const own = ownSurface() !== undefined
const sides = computed(() => props.position.split('-'))
</script>

<template>
  <div v-if="own" class="vue-flow__panel" :class="sides"><slot /></div>
  <Panel v-else :position="position"><slot /></Panel>
</template>
