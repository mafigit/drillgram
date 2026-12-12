<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { LoaderCircleIcon, PlugIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { agentActive, agentCalled, agentCalls, agentSharingEnds, leaving } from '../lib/agentSharing'

// While the open workspace is shared with an agent (J7), a chip over the canvas says so:
// waiting for an agent until the first tool call, from then on that an agent is connected, and
// that it is at work while a call runs; neutral, as all chrome (DESIGN.md). Its title says how
// long sharing has left, so it takes the pointer, though no click. What the agent changes is
// ringed on the canvas (DiagramEditor.vue). Before that workspace is left, which ends the
// sharing, a question: leave, or stay.

// The minutes left, counted anew every quarter of a minute while sharing.
const now = ref(Date.now())
let ticks: ReturnType<typeof setInterval> | undefined
watch(
  agentActive,
  (sharing) => {
    clearInterval(ticks)
    now.value = Date.now()
    if (sharing) ticks = setInterval(() => (now.value = Date.now()), 15_000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(ticks))

const timeLeft = computed(() => {
  if (agentSharingEnds.value === undefined) return undefined
  const minutes = Math.max(1, Math.ceil((agentSharingEnds.value - now.value) / 60_000))
  return minutes === 1 ? 'Sharing ends in a minute' : `Sharing ends in ${minutes} minutes`
})
</script>

<template>
  <p
    v-if="agentActive"
    role="status"
    :title="timeLeft"
    class="bg-popover/90 text-foreground fixed top-15 left-1/2 z-30 flex -translate-x-1/2 cursor-default items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap shadow-lg backdrop-blur select-none max-sm:top-26"
  >
    <LoaderCircleIcon v-if="agentCalls > 0" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
    <PlugIcon v-else class="text-muted-foreground size-3.5" aria-hidden="true" />
    <template v-if="agentCalled">Agent connected<template v-if="agentCalls > 0"> · working</template></template>
    <template v-else>Sharing · waiting for an agent</template>
  </p>

  <Dialog :open="leaving !== undefined" @update:open="(shown: boolean) => shown || leaving?.answer(false)">
    <!-- Over whatever else is open: the way out of the workspace waits for this answer. -->
    <DialogContent class="z-60 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Leave this workspace?</DialogTitle>
        <DialogDescription>
          This workspace is shared with an agent. Leaving it ends the agent's connection: its token stops working, and you start
          sharing again to connect it anew.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" @click="leaving?.answer(false)">Stay</Button>
        <Button @click="leaving?.answer(true)">Leave and stop sharing</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
