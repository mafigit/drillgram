<script setup lang="ts">
import { computed } from 'vue'
import type { Preview } from '../../lib/previews'

// A workspace's Overview, small (J160): its cards as boxes and its lines, in ink on the canvas's
// dotted ground, as the editor draws them. A picture, said by its name to those who do not see it.
const props = defineProps<{ preview: Preview; label: string }>()

/**
 * A diagram of a few cards is not blown up: the frame is at least as large as a small diagram's,
 * so one card stays card-sized beside the pictures of larger diagrams, in the middle.
 */
const SMALLEST = { width: 1800, height: 620 }

/** Room around the cards, in the diagram's pixels: a tenth of its larger side. */
const box = computed(() => {
  const { width, height } = props.preview
  const room = Math.max(width, height) * 0.1
  const [w, h] = [Math.max(width + 2 * room, SMALLEST.width), Math.max(height + 2 * room, SMALLEST.height)]
  return `${(width - w) / 2} ${(height - h) / 2} ${w} ${h}`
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
