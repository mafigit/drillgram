<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { computed, ref } from 'vue'
import { CARD_MENU_GROUPS } from './cardMenu'
import type { CardMenuGroup, CardMenuItem } from './cardMenu'

// A card's "More actions" (cardMenu.ts): the button is the slot, the list opens under it and asks
// for its entries only then, so that a change of the selection draws no card again. Its entries
// are a finger's height where the pointer is a finger (WCAG 2.5.8), in parts under a small heading
// each: this card, the model, the record (J154).
const props = defineProps<{ items: () => CardMenuItem[] }>()
const open = ref(false)
const parts = computed(() => {
  if (!open.value) return []
  const found: { group: CardMenuGroup; items: CardMenuItem[] }[] = []
  for (const item of props.items()) {
    const group = item.group ?? 'card'
    if (found.at(-1)?.group !== group) found.push({ group, items: [] })
    found.at(-1)!.items.push(item)
  }
  return found
})
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <slot />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="4"
        class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-48 rounded-lg p-1 text-sm shadow-md ring-1"
      >
        <template v-for="(part, i) in parts" :key="part.group">
          <DropdownMenuSeparator v-if="i > 0" class="bg-border -mx-1 my-1 h-px" />
          <DropdownMenuGroup :aria-label="CARD_MENU_GROUPS[part.group]">
            <DropdownMenuLabel v-if="parts.length > 1" class="text-muted-foreground px-2 pt-1 pb-0.5 text-[11px] font-medium" aria-hidden="true">{{ CARD_MENU_GROUPS[part.group] }}</DropdownMenuLabel>
            <DropdownMenuItem
              v-for="item in part.items"
              :key="item.id"
              class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none pointer-coarse:min-h-10"
              :class="{ 'text-destructive': item.destructive }"
              @select="item.run()"
            >
              <component :is="item.icon" class="size-4" :class="item.destructive ? 'text-destructive' : 'text-muted-foreground'" aria-hidden="true" />
              {{ item.label }}
              <span v-if="item.detail" class="text-muted-foreground ml-auto pl-3 text-xs tabular-nums">{{ item.detail }}</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
