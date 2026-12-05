<script setup lang="ts">
import { COLOUR_VISION_MATRICES } from '../composables/useColourPreview'

// The filters that preview the canvas as a reader with a colour-vision deficiency sees it (#51),
// one per deficiency, named `colour-vision-<id>`: `assets/main.css` points the canvas at one. Each
// is a colour matrix over red, green and blue, alpha kept (`feColorMatrix`, in linear RGB, the
// filter's own colour space, as the matrices were made for).
const values = (matrix: readonly (readonly number[])[]) =>
  [...matrix.map((row) => [...row, 0, 0].join(' ')), '0 0 0 1 0'].join(' ')
const filters = Object.entries(COLOUR_VISION_MATRICES).map(([id, matrix]) => ({ id: `colour-vision-${id}`, values: values(matrix) }))
</script>

<template>
  <svg aria-hidden="true" focusable="false" width="0" height="0" class="pointer-events-none absolute size-0 overflow-hidden">
    <defs>
      <filter v-for="filter in filters" :id="filter.id" :key="filter.id">
        <feColorMatrix type="matrix" :values="filter.values" />
      </filter>
    </defs>
  </svg>
</template>
