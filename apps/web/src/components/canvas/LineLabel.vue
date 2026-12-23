<script setup lang="ts">
import { computed } from 'vue'
import { exactLabelSize, labelSize } from './labelSize'

// The label of a line on Vue Flow's canvas, its middle at a point, on the ground it needs. As Vue
// Flow's own `EdgeText`, but as wide as labelSize.ts knows it to be: that one has the browser
// measure its text (`getBBox`) as it comes, and each of them the whole canvas laid out anew for it.
const props = defineProps<{ text: string; x: number; y: number; /** Drawn larger, far out: its glyphs are as wide as at any size then (labelSize.ts). */ far?: boolean }>()

const size = computed(() => (props.far ? exactLabelSize : labelSize)(props.text))
</script>

<template>
  <g :transform="`translate(${x} ${y})`" class="vue-flow__edge-textwrapper">
    <rect class="vue-flow__edge-textbg" :x="-size.width / 2" :y="-size.height / 2" :width="size.width" :height="size.height" rx="4" ry="4" />
    <text class="vue-flow__edge-text" text-anchor="middle" dy="0.3em">{{ text }}</text>
  </g>
</template>
