<script setup lang="ts">
import { computed, inject, provide } from 'vue'
import type { NodeProps } from '@xyflow/vue'
import ObjectNode from './ObjectNode.vue'
import { CANVAS_ACTIONS } from './types'
import type { ObjectNode as Card } from './types'

// A card as Vue Flow holds it: what it is drawn from, and no more. Vue Flow says where it stands as
// well, and a card that only moved would be drawn anew with all that is in it. Whether it is locked
// comes with the card and not from the editor, so that a thousand of them need not change at once
// where the past is looked at (inPieces.ts).
const props = defineProps<NodeProps<Card>>()

const actions = inject(CANVAS_ACTIONS)
if (actions) provide(CANVAS_ACTIONS, { ...actions, locked: computed(() => props.data.locked !== undefined), frozenWhy: computed(() => props.data.locked?.why) })
</script>

<template>
  <ObjectNode :id="id" :data="data" :selected="selected" :width="width" :height="height" />
</template>
