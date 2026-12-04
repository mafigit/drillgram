<script setup lang="ts">
import type { ElementKind } from '@drillgram/model'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { KIND_ICON, KIND_LABEL } from './canvas/kinds'

// "Connect to…" (a card's actions): a line drawn without a drag, for the keyboard and for anyone
// who cannot drag a handle (WCAG 2.1.1). The cards of the view, found by typing; the one picked is
// connected as a drawn line is, and its label is asked for.
defineProps<{
  /** The card the line starts at; none: closed. */
  from?: { id: string; name: string }
  /** The cards it can go to, itself left out. */
  cards: { id: string; name: string; kind: ElementKind }[]
}>()
const emit = defineEmits<{ pick: [to: string]; close: [] }>()

// A card picked: its line's label is asked for next and takes the cursor (DiagramEditor.vue). The
// closing dialog would give the focus back to the button it came from, and what is typed next
// went there.
let picked = false
function pick(to: string) {
  picked = true
  emit('pick', to)
}
function closed(event: Event) {
  if (picked) event.preventDefault()
  picked = false
}
</script>

<template>
  <CommandDialog
    :open="from !== undefined"
    :title="from ? `Connect &quot;${from.name}&quot; to` : ''"
    description="Pick the card the line goes to; its label is asked for next."
    @update:open="(open: boolean) => open || emit('close')"
    @close-auto-focus="closed"
  >
    <CommandInput placeholder="Find a card" aria-label="Find a card" />
    <CommandList aria-label="Cards to connect to">
      <CommandEmpty>No card found.</CommandEmpty>
      <CommandGroup>
      <CommandItem v-for="card in cards" :key="card.id" :value="card.name" @select="pick(card.id)">
        <span class="kind-chip grid size-5 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${card.kind})` }">
          <component :is="KIND_ICON[card.kind]" class="size-3" aria-hidden="true" />
        </span>
        {{ card.name }}
        <span class="text-muted-foreground ml-auto text-xs">{{ KIND_LABEL[card.kind] }}</span>
      </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
