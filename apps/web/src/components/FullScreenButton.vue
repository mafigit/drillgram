<script setup lang="ts">
import { ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { MaximizeIcon, MinimizeIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { showError } from '../composables/useErrors'

// The viewer's (J80): a frame in somebody's page opens to the whole screen, and back. Only
// where the browser lets this page do it (an iframe needs `allow="fullscreen"`, as embed.js
// gives it; an iPhone does not let a page).
const offered = typeof document !== 'undefined' && document.fullscreenEnabled
const whole = ref(document.fullscreenElement !== null)
useEventListener(document, 'fullscreenchange', () => (whole.value = document.fullscreenElement !== null))

async function toggle() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    showError('This browser did not open the diagram on the whole screen.')
  }
}
</script>

<template>
  <Button
    v-if="offered"
    variant="ghost"
    size="icon"
    aria-label="Full screen"
    :title="whole ? 'Leave full screen' : 'Full screen'"
    :aria-pressed="whole"
    :class="{ 'bg-accent': whole }"
    @click="toggle"
  >
    <MinimizeIcon v-if="whole" aria-hidden="true" />
    <MaximizeIcon v-else aria-hidden="true" />
  </Button>
</template>
