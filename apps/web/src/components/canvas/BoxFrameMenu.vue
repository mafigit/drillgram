<script setup lang="ts">
import { EllipsisIcon } from '@lucide/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { inject } from 'vue'
import { Button } from '@/components/ui/button'
import { CANVAS_FRAME_ACTIONS } from './types'

// "More actions" on the frame of the opened box: what the box's card offers that belongs on its frame
// (J109: "Add port"), in a menu as on the card. It stands in the frame's own element on the canvas,
// whichever canvas that is; none where there is nothing to offer, nor outside the editor.
defineProps<{ name: string }>()
const actions = inject(CANVAS_FRAME_ACTIONS, undefined)
</script>

<template>
  <DropdownMenuRoot v-if="actions?.length" :modal="false">
    <DropdownMenuTrigger as-child>
      <Button
        variant="ghost"
        size="icon-xs"
        class="nodrag nopan text-muted-foreground pointer-events-auto absolute top-3 right-3"
        aria-label="More actions"
        :title="`More actions on ${name}`"
        @click.stop
      >
        <EllipsisIcon aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="4"
        class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-48 rounded-lg p-1 text-sm shadow-md ring-1"
      >
        <DropdownMenuItem
          v-for="action in actions"
          :key="action.id"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
          @select="action.run()"
        >
          <component :is="action.icon" class="text-muted-foreground size-4" aria-hidden="true" />
          {{ action.label }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
