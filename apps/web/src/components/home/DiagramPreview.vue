<script setup lang="ts">
import { computed } from 'vue'
import { previewFrame } from '../../lib/previews'
import type { Preview } from '../../lib/previews'

// A workspace's Overview, small (J160): its cards as boxes and its lines, in ink on the canvas's
// dotted ground, as the editor draws them. A picture, said by its name to those who do not see it.
const props = defineProps<{ preview: Preview; label: string }>()

const box = computed(() => {
  const { x, y, width, height } = previewFrame(props.preview)
  return `${x} ${y} ${width} ${height}`
})
</script>

<template>
  <svg role="img" :aria-label="label" :viewBox="box" preserveAspectRatio="xMidYMid meet" class="preview size-full">
    <line v-for="([x1, y1, x2, y2], at) in preview.lines" :key="`l${at}`" :x1="x1" :y1="y1" :x2="x2" :y2="y2" class="preview-line" />
    <rect v-for="([x, y, w, h], at) in preview.boxes" :key="`b${at}`" :x="x" :y="y" :width="w" :height="h" rx="14" class="preview-box" />
  </svg>
</template>

<style scoped>
.preview-line {
  stroke: color-mix(in oklch, var(--foreground) 35%, transparent);
  stroke-width: 1.25;
  vector-effect: non-scaling-stroke;
}
.preview-box {
  fill: var(--card);
  stroke: color-mix(in oklch, var(--foreground) 55%, transparent);
  stroke-width: 1.25;
  vector-effect: non-scaling-stroke;
}
</style>
