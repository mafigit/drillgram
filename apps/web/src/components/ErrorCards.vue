<script setup lang="ts">
import { toValue } from 'vue'
import { CircleAlertIcon, LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useErrors } from '../composables/useErrors'

// What went wrong, on cards in the top right corner (App.vue places them): each says it in
// words, goes by itself after a while and has a button to close it sooner; one with a way on
// (`action`: "Try again") waits for it, and one that stays for its reader. `role="alert"` reads it out at once.
const { errors, dismiss } = useErrors()
</script>

<template>
  <TransitionGroup name="error-card" tag="ul" aria-label="Errors" class="flex flex-col items-end gap-2">
    <li
      v-for="error in errors"
      :key="error.id"
      role="alert"
      data-testid="error-card"
      class="error-card bg-popover text-popover-foreground flex w-80 max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-xl border py-2.5 pr-1.5 pl-3 text-sm shadow-lg"
    >
      <CircleAlertIcon class="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div class="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p class="max-h-60 w-full overflow-y-auto leading-snug whitespace-pre-line">{{ toValue(error.text) }}</p>
        <Button v-if="error.action" variant="outline" size="sm" :disabled="error.action.busy?.()" :aria-busy="error.action.busy?.()" @click="error.action.press">
          <LoaderCircleIcon v-if="error.action.busy?.()" class="size-4 animate-spin" aria-hidden="true" />
          {{ error.action.label }}
        </Button>
      </div>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground -mt-0.5 shrink-0" aria-label="Close" title="Close" @click="dismiss(error.id)">
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  </TransitionGroup>
</template>

<style scoped>
/* A red edge on the left says "error" before the words are read. */
.error-card {
  border-left: 3px solid var(--destructive);
}

/* It slides in from the right and fades out; without motion it only appears and goes. */
.error-card-enter-active,
.error-card-leave-active {
  transition:
    opacity 150ms ease,
    transform 150ms ease;
}

.error-card-enter-from,
.error-card-leave-to {
  opacity: 0;
  transform: translateX(12px);
}

@media (prefers-reduced-motion: reduce) {
  .error-card-enter-active,
  .error-card-leave-active {
    transition: none;
  }
}
</style>
