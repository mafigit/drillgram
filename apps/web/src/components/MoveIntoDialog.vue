<script setup lang="ts">
import { ArrowUpToLineIcon } from '@lucide/vue'
import type { ElementKind } from '@drillgram/model'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { KIND_ICON, KIND_LABEL } from './canvas/kinds'

// "Move into…" (a card's actions, J121): a box goes into another box of the model, or out to the
// top, keeping its id, parts and connections. The places, found by typing: the top first when it
// stands in a box, then every box it may go into, each with the boxes it stands in, so two boxes
// of one name are told apart ("API, in Ride Platform").
defineProps<{
  /** The box that moves; none: closed. */
  box?: { id: string; name: string }
  /** Whether it stands in a box, so that it can go out to the top. */
  top: boolean
  /** The boxes it can go into (`moveTargets`), each with the names of the boxes it stands in, outermost first. */
  places: { id: string; name: string; kind: ElementKind; within: string[] }[]
}>()
const emit = defineEmits<{ pick: [into: string | undefined]; close: [] }>()

/** What a place is called, read out and matched: its name, and where it stands. */
const said = (place: { name: string; within: string[] }) => (place.within.length === 0 ? place.name : `${place.name}, in ${place.within.join(' / ')}`)
const TOP = 'The top: on the Overview'
</script>

<template>
  <CommandDialog
    :open="box !== undefined"
    :title="box ? `Move &quot;${box.name}&quot; into` : ''"
    description="Pick the box it goes into. It keeps its parts and connections; undo takes the move back."
    @update:open="(open: boolean) => open || emit('close')"
  >
    <CommandInput placeholder="Find a box" aria-label="Find a box" />
    <CommandList aria-label="Places to move it to">
      <CommandEmpty>No box found.</CommandEmpty>
      <CommandGroup>
        <CommandItem v-if="top" :value="TOP" :aria-label="TOP" @select="emit('pick', undefined)">
          <span class="bg-muted grid size-5 place-items-center rounded-md">
            <ArrowUpToLineIcon class="size-3" aria-hidden="true" />
          </span>
          <span class="flex-1">The top</span>
          <span class="text-muted-foreground shrink-0 text-xs">On the Overview</span>
        </CommandItem>
        <CommandItem v-for="place in places" :key="place.id" :value="said(place)" :aria-label="said(place)" @select="emit('pick', place.id)">
          <span class="kind-chip grid size-5 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${place.kind})` }">
            <component :is="KIND_ICON[place.kind]" class="size-3" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1 truncate">
            {{ place.name }}
            <span v-if="place.within.length > 0" class="text-muted-foreground">in {{ place.within.join(' / ') }}</span>
          </span>
          <span class="text-muted-foreground shrink-0 text-xs">{{ KIND_LABEL[place.kind] }}</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
