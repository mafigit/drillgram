<script setup lang="ts">
import { computed, inject } from 'vue'
import { ShapesIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { CANVAS_ACTIONS } from './types'

// Under a card kept as drawn (J181), what an import had no shape of ours for: the button that makes
// it one, from the list of "Change kind…" (J122). It stands in the card's own element on the canvas,
// whichever canvas that is.
defineProps<{ id: string }>()

const actions = inject(CANVAS_ACTIONS)
const locked = computed(() => actions?.locked.value === true)
</script>

<template>
  <Button
    variant="outline"
    size="xs"
    class="card-convert nodrag nopan absolute top-full left-1/2 z-10 mt-1.5 -translate-x-1/2 text-[11px] whitespace-nowrap shadow-sm"
    :title="actions?.frozenWhy?.value ?? (locked ? 'Unlock the diagram to convert it' : 'Make it a shape of ours: pick which')"
    :disabled="locked"
    @click.stop="actions?.changeKind(id)"
    @dblclick.stop
  >
    <ShapesIcon aria-hidden="true" />
    Convert to Drillgram shape
  </Button>
</template>
