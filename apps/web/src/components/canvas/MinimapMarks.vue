<script setup lang="ts">
import { computed } from 'vue'
import { markList } from './cameraMarks'
import type { CameraMarks } from './cameraMarks'
import { minimapScale } from './gesture'
import { useCanvasSurface, viewOf } from './surface'

// The camera marks (J73) on the minimap: a number where each one looks, big while M is pressed.
// Drawn inside the minimap's picture, which is in the diagram's own measures: sizes are scaled
// so that they stay the same on the screen however much of the diagram the minimap shows.
const props = defineProps<{
  marks: CameraMarks
  lit: boolean
  /** The minimap's size on the screen, in px. */
  width: number
  height: number
}>()

const surface = useCanvasSurface()
const camera = viewOf(surface)
const cards = computed(() => surface.getNodes.value.filter((node) => !node.hidden).map(({ position, width, height }) => ({ ...position, width: Number(width ?? 0), height: Number(height ?? 0) })))
/** Diagram units per px of the minimap. */
const scale = computed(() => minimapScale(cards.value, camera.value, surface.dimensions.value, { width: props.width, height: props.height }))

const shown = computed(() => markList(props.marks))
</script>

<template>
  <g
    v-for="mark in shown"
    :key="mark.mark"
    data-testid="minimap-mark"
    class="minimap-mark"
    :class="{ 'is-lit': lit }"
    :data-lit="String(lit)"
  >
    <circle :cx="mark.x" :cy="mark.y" :r="(lit ? 10 : 7) * scale" />
    <text :x="mark.x" :y="mark.y" :font-size="(lit ? 13 : 9) * scale" text-anchor="middle" dominant-baseline="central">{{ mark.mark }}</text>
  </g>
</template>
