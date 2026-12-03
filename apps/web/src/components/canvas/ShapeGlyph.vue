<script setup lang="ts">
import { computed } from 'vue'
import type { BoxShape } from '@drillgram/model'
import { NETWORK_SHAPES, boxShape } from './shapes'

// A shape drawn small, for a list of shapes: the same paths as on a card (shapes.ts). A shape
// without an outline (a text, a comment) shows where it is as a faint dashed box.
// A network shape is drawn three times as large and shown at the same size: at 24 by 16 its sign
// (the router's arrows, the firewall's bricks) would have no room.
const props = defineProps<{ shape: BoxShape }>()
const scale = computed(() => (NETWORK_SHAPES.includes(props.shape) ? 3 : 1))
const drawing = computed(() => boxShape(props.shape, 24 * scale.value, 16 * scale.value))
</script>

<template>
  <svg
    class="size-5"
    :viewBox="`${-scale} ${-scale} ${26 * scale} ${18 * scale}`"
    fill="none"
    stroke="currentColor"
    :stroke-width="1.5 * scale"
    aria-hidden="true"
  >
    <path v-if="drawing.look === 'none'" :d="drawing.outline" :stroke-width="scale" stroke-dasharray="2 2" opacity="0.5" />
    <path v-else :d="drawing.outline" :stroke="drawing.look === 'ground' ? 'none' : undefined" :fill="drawing.look === 'solid' ? 'currentColor' : drawing.look === 'note' ? 'var(--note)' : undefined" />
    <path v-for="line in drawing.lines" :key="line" :d="line" />
    <path v-for="dot in drawing.filled ?? []" :key="dot" :d="dot" fill="currentColor" stroke="none" />
  </svg>
</template>
