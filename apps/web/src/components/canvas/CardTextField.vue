<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import MarkdownField from '../MarkdownField.vue'
import { useCanvasSurface } from './surface'
import { CANVAS_ACTIONS } from './types'

// A card's text being written over the card, as it was written (Markdown), with buttons for the
// usual marks (J44). Leaving the field or Ctrl/Cmd with Enter saves, Escape does not. The field is
// as large on the screen however the diagram is zoomed: drawn at a fixed size and scaled back by the
// zoom, from its top middle, which the canvas that holds it puts under the card's name.
const props = defineProps<{
  id: string
  /** What the card says now. */
  text?: string
  /** What the field begins with where the card says nothing. */
  otherwise?: string
}>()
const emit = defineEmits<{ done: [] }>()

const actions = inject(CANVAS_ACTIONS)
const { transform } = useCanvasSurface()
const text = ref(props.text ?? props.otherwise ?? '')
const look = computed(() => ({ width: '340px', height: '280px', transform: `translateX(-50%) scale(${1 / transform.value[2]})`, transformOrigin: 'top center' }))

/** Told once: a field taken away is left, too. */
let over = false
function leave(save: boolean) {
  if (over) return
  over = true
  emit('done')
  if (save && text.value.trim() !== (props.text ?? '')) actions?.describe(props.id, text.value)
}
</script>

<template>
  <MarkdownField
    v-model="text"
    label="Description"
    placeholder="Markdown works."
    autofocus
    class="nodrag nopan nowheel absolute top-0 left-1/2 z-10 text-xs leading-snug shadow-lg"
    :style="look"
    @save="leave(true)"
    @leave="leave(true)"
    @cancel="leave(false)"
  />
</template>
