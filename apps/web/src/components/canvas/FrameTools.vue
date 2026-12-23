<script setup lang="ts">
import { XIcon } from '@lucide/vue'

// What stands on a frame around cards in the editor: the × that deletes it (#90), its cards stay.
// It stands in the frame's own element on the canvas, whichever canvas that is: as large as the frame,
// moving with the camera, and marked `group/frame`, so that the × shows while the focus is in it.
defineProps<{
  name: string
  /** The frame is pointed at or chosen: the × is to be seen. */
  shown: boolean
}>()
const emit = defineEmits<{ remove: [] }>()
</script>

<template>
  <!-- 24 px of the screen whatever the zoom, 44 for a finger, and a pixel to spare: the zoom's
       division rounds down. -->
  <button
    type="button"
    :aria-label="`Delete the group ${name}`"
    title="Delete this frame: its cards stay"
    class="nodrag nopan text-muted-foreground hover:bg-accent hover:text-foreground pointer-events-auto absolute top-1 right-1 grid size-[calc(25px/var(--zoom,1))] place-items-center rounded-md pointer-coarse:size-[calc(45px/var(--zoom,1))]"
    :class="shown ? 'visible' : 'invisible group-focus-within/frame:visible'"
    @click.stop="emit('remove')"
    @dblclick.stop
  >
    <XIcon class="size-[calc(14px/var(--zoom,1))]" aria-hidden="true" />
  </button>
</template>
