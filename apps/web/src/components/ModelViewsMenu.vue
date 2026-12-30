<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import type { Component } from 'vue'
import { ChartNoAxesGanttIcon, ClipboardCheckIcon, Grid3x3Icon, LayersIcon, ListTreeIcon, NetworkIcon, ScrollTextIcon, TagsIcon } from '@lucide/vue'
import { DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import type { ModelViewEntry, ModelViewKey, ModelViewsMenu } from '../session/modelViews'
import NewSequenceDiagram from './NewSequenceDiagram.vue'

// "Model views" (J98), with the zoom bottom right: the other ways to look at the model in one
// menu, each entry its icon and its name in words. As a row of icons they were named only in
// their tooltips, which a finger never sees. The button says its name too, but on a phone, where
// the menu says it at its top.
// What it offers and says is session/modelViews.ts's.
const props = defineProps<{ menu: ModelViewsMenu }>()
const emit = defineEmits<{ open: [view: Exclude<ModelViewKey, 'sequence'>]; sequence: [name: string] }>()

const ICON: Record<ModelViewKey, Component> = {
  matrix: Grid3x3Icon,
  graph: NetworkIcon,
  tree: ListTreeIcon,
  requirements: ClipboardCheckIcon,
  tags: TagsIcon,
  decisions: ScrollTextIcon,
  sequence: ChartNoAxesGanttIcon,
}

const sequenceOpen = ref(false)
const trigger = useTemplateRef<{ $el: HTMLElement }>('trigger')
const anchor = computed(() => trigger.value?.$el)
/** The entry chosen opens a dialog or a form: the closing menu leaves the cursor to it. */
const elsewhere = ref(false)
function choose({ key, opens }: ModelViewEntry) {
  elsewhere.value = opens !== 'panel'
  if (key === 'sequence') sequenceOpen.value = true
  else emit('open', key)
}

const ITEM = 'data-highlighted:bg-accent data-[state=checked]:bg-accent/60 flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none'
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <Button
        ref="trigger"
        variant="ghost"
        size="sm"
        :aria-label="props.menu.title"
        :title="props.menu.about"
        class="max-sm:size-8 max-sm:px-0"
        :class="{ 'bg-accent': props.menu.on }"
      >
        <LayersIcon aria-hidden="true" />
        <span class="max-sm:sr-only">{{ props.menu.title }}</span>
        <span class="tool-word" aria-hidden="true">Views</span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        side="top"
        align="end"
        :side-offset="6"
        :collision-padding="8"
        class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-56 rounded-lg p-1 text-sm shadow-md ring-1"
        @close-auto-focus="(event: Event) => elsewhere && ((elsewhere = false), event.preventDefault())"
      >
        <DropdownMenuLabel class="text-muted-foreground px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide uppercase sm:hidden">{{ props.menu.title }}</DropdownMenuLabel>
        <template v-for="entry in props.menu.entries" :key="entry.key">
          <DropdownMenuSeparator v-if="entry.apart" class="bg-border -mx-1 my-1 h-px" />
          <!-- A panel: checked while open, and pressed again it closes. -->
          <DropdownMenuCheckboxItem v-if="entry.opens === 'panel'" :model-value="entry.open" :class="ITEM" @select="choose(entry)">
            <component :is="ICON[entry.key]" class="text-muted-foreground size-4" aria-hidden="true" />
            <span class="font-medium">{{ entry.says }}</span>
            <span v-if="entry.marked" class="bg-foreground ml-auto size-1.5 rounded-full" aria-hidden="true" />
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem v-else :class="ITEM" @select="choose(entry)">
            <component :is="ICON[entry.key]" class="text-muted-foreground size-4" aria-hidden="true" />
            <span class="font-medium">{{ entry.says }}</span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
  <NewSequenceDiagram v-model:open="sequenceOpen" :anchor="anchor" @add="(name) => emit('sequence', name)" />
</template>
