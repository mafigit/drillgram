<script setup lang="ts">
import { LoaderCircleIcon, PlugIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { agentActive, agentCalls, leaving } from '../lib/agentSharing'

// While an MCP client is connected to the open workspace (J7), a chip over the canvas says so,
// and that it is at work while a tool call runs; neutral, as all chrome (DESIGN.md). What it
// changes is ringed on the canvas (DiagramEditor.vue). Before that workspace is left, which ends
// the agent's connection, a question: leave, or stay.
</script>

<template>
  <p
    v-if="agentActive"
    role="status"
    class="bg-popover/90 text-foreground pointer-events-none fixed top-15 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap shadow-lg backdrop-blur max-sm:top-26"
  >
    <LoaderCircleIcon v-if="agentCalls > 0" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
    <PlugIcon v-else class="text-muted-foreground size-3.5" aria-hidden="true" />
    Agent connected<template v-if="agentCalls > 0"> · working</template>
  </p>

  <Dialog :open="leaving !== undefined" @update:open="(shown: boolean) => shown || leaving?.answer(false)">
    <!-- Over whatever else is open: the way out of the workspace waits for this answer. -->
    <DialogContent class="z-60 sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Leave this workspace?</DialogTitle>
        <DialogDescription>
          An agent is connected to this workspace. Leaving it ends the agent's connection: its token stops working, and you start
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
