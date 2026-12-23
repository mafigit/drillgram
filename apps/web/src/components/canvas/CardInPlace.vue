<script setup lang="ts">
import { computed } from 'vue'
import type { Piece } from '../../scene/picture'
import CardNameField from './CardNameField.vue'
import CardTextField from './CardTextField.vue'
import { wordsOf } from './pieceWords'
import type { ObjectNode } from './types'

// What is being written on a card in its place, on the canvas that paints its diagram
// (PaintedCanvas.vue): over its name where that is painted, or under it for its text. On Vue Flow's
// canvas the same two fields stand in the card itself (ObjectNode.vue).
const props = defineProps<{ id: string; data: ObjectNode['data']; piece: Piece; what: 'name' | 'text' }>()
const emit = defineEmits<{ done: [] }>()

/** The air at the sides of a card, and over the first line of one that has no name. */
const AIR = 12
const at = computed(() => {
  const card = props.piece.rect ?? props.piece.box
  const words = wordsOf(props.piece)
  const name = words.find(({ part }) => part === 'title')?.box
  if (props.what === 'name') {
    // As wide as the card, or as the name where that stands out of it; as high as all its lines, so
    // that nothing painted of it is seen beside the field.
    const box = name ?? { ...card, y: card.y + AIR, height: 0 }
    const left = Math.min(card.x + AIR, box.x)
    return { left, top: box.y, width: Math.max(card.x + card.width - AIR, box.x + box.width) - left, height: box.height }
  }
  const above = words.flatMap(({ part, box }) => (part === 'title' || part === 'type' ? [box.y + box.height] : []))
  return { left: card.x, top: above.length > 0 ? Math.max(...above) : card.y + AIR, width: card.width, height: 0 }
})
</script>

<template>
  <div data-testid="card-in-place" class="pointer-events-auto absolute" :class="what === 'name' && 'grid items-stretch'" :style="{ left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` }">
    <CardNameField v-if="what === 'name'" :id="id" :name="data.name" @done="emit('done')" />
    <CardTextField v-else :id="id" :text="data.description" :otherwise="piece.of === 'note' ? data.name : undefined" @done="emit('done')" />
  </div>
</template>
