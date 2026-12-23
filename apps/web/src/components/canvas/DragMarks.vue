<script setup lang="ts">
import type { Guide } from './alignment'
import type { Box } from './geometry'

// What a canvas marks while a card is dragged or resized, in the diagram's own measures over its cards:
// where the card would land, what it is in line with, the gaps that are equal, the sizes that are
// another card's (session/drag.ts). It takes no press.
defineProps<{
  /** Where the card would lie, were it let go now. */
  lands?: Box
  guides?: readonly Guide[]
  gaps?: readonly Guide[]
  sizes?: readonly Guide[]
}>()

/** How long the end marks of a gap are, across it. */
const GAP_MARK = 12
/** How far a guide reaches past the outermost cards, so it reads as a line and not as an edge. */
const GUIDE_OVERSHOOT = 24

/** Along what it marks, `across` wide. */
const along = ({ upright, at, from, to }: Guide, across: number, over = 0) => {
  const [aside, length] = [at - (across > 1 ? across / 2 : 0), to - from + 2 * over]
  return upright
    ? { transform: `translate(${aside}px, ${from - over}px)`, width: `${across}px`, height: `${length}px` }
    : { transform: `translate(${from - over}px, ${aside}px)`, width: `${length}px`, height: `${across}px` }
}
</script>

<template>
  <div
    v-for="guide in guides"
    :key="`${guide.upright} ${guide.at} ${guide.from}`"
    data-testid="alignment-guide"
    class="pointer-events-none absolute top-0 left-0 bg-(--line-green)"
    :style="along(guide, 1, GUIDE_OVERSHOOT)"
  />
  <template v-for="[kind, marks] in [['spacing-guide', gaps], ['size-guide', sizes]] as const" :key="kind">
    <div
      v-for="mark in marks"
      :key="`${mark.upright} ${mark.at} ${mark.from}`"
      :data-testid="kind"
      class="pointer-events-none absolute top-0 left-0 flex items-center justify-center border-(--line-green)"
      :class="mark.upright ? 'border-y-2' : 'border-x-2'"
      :style="along(mark, GAP_MARK)"
    >
      <div class="bg-(--line-green)" :class="mark.upright ? 'h-full w-0.5' : 'h-0.5 w-full'" />
    </div>
  </template>
  <div
    v-if="lands"
    data-testid="drop-preview"
    class="border-primary/70 bg-primary/5 pointer-events-none absolute top-0 left-0 rounded-xl border-2 border-dashed"
    :style="{ transform: `translate(${lands.x}px, ${lands.y}px)`, width: `${lands.width}px`, height: `${lands.height}px` }"
  />
</template>
