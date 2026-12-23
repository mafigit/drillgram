<script setup lang="ts">
import { inject, ref } from 'vue'
import { vFocus } from '@/lib/focus'
import { CANVAS_ACTIONS } from './types'

// A card's name being written where it stands (J2): Enter or leaving the field saves, Escape does
// not. Where it goes is said by the canvas that holds it.
const props = defineProps<{ id: string; name: string }>()
const emit = defineEmits<{ done: [] }>()

const actions = inject(CANVAS_ACTIONS)
const name = ref(props.name)
/** Told once: a field taken away is left, too. */
let over = false
function leave(save: boolean) {
  if (over) return
  over = true
  emit('done')
  if (save) actions?.rename(props.id, name.value)
}
</script>

<template>
  <input
    v-model="name"
    v-focus.select
    aria-label="Title"
    autocomplete="off"
    class="nodrag nopan bg-background w-full rounded-sm border px-1 text-center text-[15px] font-semibold outline-none"
    @keydown.enter="leave(true)"
    @keydown.esc="leave(false)"
    @blur="leave(true)"
  />
</template>
