<script setup lang="ts">
import { computed } from 'vue'
import { useCanvasSurface } from './surface'

// A panel at an edge of the canvas: a box by classes, which the styles and the rules of what lies free
// (formPlace.ts) go by. They are Vue Flow's names, whose own panel stands on its canvas.
const props = defineProps<{ position: `${'top' | 'bottom'}-${'left' | 'center' | 'right'}` }>()
const { panel } = useCanvasSurface()
const sides = computed(() => props.position.split('-'))
</script>

<template>
  <component :is="panel" v-if="panel" :position="position"><slot /></component>
  <div v-else class="vue-flow__panel" :class="sides"><slot /></div>
</template>

<style>
/* 15 px from the edges it is named after. In a layer made after the utilities': over them, as Vue Flow's own rules are, and under the app's. */
@layer canvas-panel {
  .vue-flow__panel {
    position: absolute;
    z-index: 5;
    margin: 15px;

    &.top {
      top: 0;
    }

    &.bottom {
      bottom: 0;
    }

    &.left {
      left: 0;
    }

    &.right {
      right: 0;
    }

    &.center {
      left: 50%;
      transform: translateX(calc(-50% - 15px));
    }
  }
}
</style>
