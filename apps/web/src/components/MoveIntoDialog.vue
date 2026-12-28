<script setup lang="ts">
import { ArrowUpToLineIcon } from '@lucide/vue'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { MOVE_WORDS } from '../session/boxMenus'
import type { MoveMenu } from '../session/boxMenus'
import { KIND_ICON } from './canvas/kinds'

// "Move into…" (a card's actions, J121): a box goes into another box of the model, or out to the
// top, keeping its id, parts and connections. The places, found by typing: the top first when it
// stands in a box, then every box it may go into, each with the boxes it stands in, so two boxes
// of one name are told apart ("API, in Ride Platform").
defineProps<{
  /** What it shows (`moveMenu`); none: closed. */
  menu?: MoveMenu
}>()
const emit = defineEmits<{ pick: [into: string | undefined]; close: [] }>()
</script>

<template>
  <CommandDialog
    :open="menu !== undefined"
    :title="menu?.title ?? ''"
    :description="menu?.says ?? ''"
    @update:open="(open: boolean) => open || emit('close')"
  >
    <CommandInput :placeholder="MOVE_WORDS.search" :aria-label="MOVE_WORDS.search" />
    <CommandList :aria-label="MOVE_WORDS.list">
      <CommandEmpty>{{ MOVE_WORDS.none }}</CommandEmpty>
      <CommandGroup>
        <CommandItem v-if="menu?.top" :value="menu.top.says" :aria-label="menu.top.says" @select="emit('pick', undefined)">
          <span class="bg-muted grid size-5 place-items-center rounded-md">
            <ArrowUpToLineIcon class="size-3" aria-hidden="true" />
          </span>
          <span class="flex-1">{{ menu.top.name }}</span>
          <span class="text-muted-foreground shrink-0 text-xs">{{ menu.top.about }}</span>
        </CommandItem>
        <CommandItem v-for="place in menu?.places" :key="place.id" :value="place.says" :aria-label="place.says" @select="emit('pick', place.id)">
          <span class="kind-chip grid size-5 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${place.kind})` }">
            <component :is="KIND_ICON[place.kind]" class="size-3" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1 truncate">
            {{ place.name }}
            <span v-if="place.within.length > 0" class="text-muted-foreground">in {{ place.within.join(' / ') }}</span>
          </span>
          <span class="text-muted-foreground shrink-0 text-xs">{{ place.about }}</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
