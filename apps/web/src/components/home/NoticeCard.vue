<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useNotice } from '../../composables/useNotice'

// The note that says what a press on Home did (J165), at the foot of the page where the eye
// follows the hand, with what it offers (Undo, Open) and a way to put it away.
const { notice, dismiss } = useNotice()

function act() {
  const now = notice.value
  if (!now?.action) return
  dismiss(now.id)
  void now.action.run()
}
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4" aria-live="polite">
    <div
      v-if="notice"
      :key="notice.id"
      role="status"
      class="bg-popover text-popover-foreground ring-foreground/10 pointer-events-auto flex max-w-full items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-3 text-sm shadow-md ring-1"
    >
      <span class="min-w-0 truncate">{{ notice.text }}</span>
      <Button v-if="notice.action" variant="ghost" size="sm" class="pointer-coarse:h-11" @click="act">{{ notice.action.label }}</Button>
      <Button variant="ghost" size="icon-sm" class="text-muted-foreground pointer-coarse:size-11" aria-label="Close the note" @click="dismiss(notice.id)">
        <XIcon aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>
