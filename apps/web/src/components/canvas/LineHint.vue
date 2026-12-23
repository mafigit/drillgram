<script setup lang="ts">
import { inject } from 'vue'
import { LightbulbIcon } from '@lucide/vue'
import { CANVAS_ACTIONS, hintsLabel } from './types'

// The marker of a line that breaks a rule of its notation (J87): pressed, it opens the hints. It
// stands in the line's own element on the canvas, whichever canvas that is: left of the line's label,
// or where a label would be, and as large as the label (`scale`).
defineProps<{ hints: readonly string[]; x: number; y: number; scale?: number }>()

const actions = inject(CANVAS_ACTIONS, undefined)
</script>

<template>
  <g role="button" class="hint-mark-line" :aria-label="hintsLabel(hints)" :transform="`translate(${x} ${y}) scale(${scale ?? 1})`" @click.stop="actions?.showHints()">
    <circle r="8" />
    <LightbulbIcon :x="-5" :y="-5" :width="10" :height="10" aria-hidden="true" />
  </g>
</template>
