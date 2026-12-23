<script setup lang="ts">
import type { Piece } from '../../scene/picture'

// What goes with a piece of the painting (CanvasThings.vue), of the piece as it is painted now. `far`
// has those that are another way far out than near; it is looked up here, so that one that is
// painted anew at a step of the zoom renders this alone.
defineProps<{ piece: Piece; far?: ReadonlyMap<string, Piece> }>()
</script>

<template>
  <slot :now="far?.get(piece.id) ?? piece" />
</template>
