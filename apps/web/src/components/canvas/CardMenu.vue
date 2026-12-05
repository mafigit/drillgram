<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import type { CardMenuItem } from './cardMenu'

// A card's "More actions" (cardMenu.ts): the button is the slot, the list opens under it and asks
// for its entries only then, so that a change of the selection draws no card again. Its entries
// are a finger's height where the pointer is a finger (WCAG 2.5.8).
defineProps<{ items: () => CardMenuItem[] }>()
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <slot />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="4"
        class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-48 rounded-lg p-1 text-sm shadow-md ring-1"
      >
        <DropdownMenuItem
          v-for="item in items()"
          :key="item.id"
          class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none pointer-coarse:min-h-10"
          @select="item.run()"
        >
          <component :is="item.icon" class="text-muted-foreground size-4" aria-hidden="true" />
          {{ item.label }}
          <span v-if="item.detail" class="text-muted-foreground ml-auto pl-3 text-xs tabular-nums">{{ item.detail }}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
