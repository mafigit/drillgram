<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { ChartNoAxesGanttIcon, ClipboardCheckIcon, Grid3x3Icon, LayersIcon, ListTreeIcon, NetworkIcon, ScrollTextIcon, TagsIcon } from '@lucide/vue'
import { DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import NewSequenceDiagram from './NewSequenceDiagram.vue'

// "Model views" (J98), with the zoom bottom right: the other ways to look at the model in one
// menu, each entry its icon and its name in words. As a row of icons they were named only in
// their tooltips, which a finger never sees. The button says its name too, but on a phone, where
// the menu says it at its top.
const props = defineProps<{
  /** "New sequence diagram" changes the workspace: not offered locked nor in the viewer; UML's, only where UML is in use (J117). */
  sequence: boolean
  /** The panel of the tags is open; `tagged`: a tag is in focus, hidden or a perspective on. */
  tags: boolean
  tagged: boolean
  /** The panel of the decisions is open. */
  decisions: boolean
  /** "Requirements", SysML's grid (SysML 5/10): only where the workspace uses SysML (J117). */
  requirements?: boolean
}>()
const emit = defineEmits<{ open: [view: 'matrix' | 'graph' | 'tree' | 'tags' | 'decisions' | 'requirements']; sequence: [name: string] }>()

const sequenceOpen = ref(false)
const trigger = useTemplateRef<{ $el: HTMLElement }>('trigger')
const anchor = computed(() => trigger.value?.$el)
/** The entry chosen opens a dialog or a form: the closing menu leaves the cursor to it. */
const elsewhere = ref(false)
function choose(what: 'matrix' | 'graph' | 'tree' | 'tags' | 'decisions' | 'requirements' | 'sequence') {
  elsewhere.value = what !== 'tags' && what !== 'decisions'
  if (what === 'sequence') sequenceOpen.value = true
  else emit('open', what)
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
        aria-label="Model views"
        :title="`Model views: the matrix, the graph and the tree of the model, tags, decisions${props.sequence ? ', a new sequence diagram' : ''}`"
        class="max-sm:size-8 max-sm:px-0"
        :class="{ 'bg-accent': props.tags || props.tagged || props.decisions }"
      >
        <LayersIcon aria-hidden="true" />
        <span class="max-sm:sr-only">Model views</span>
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
        <DropdownMenuLabel class="text-muted-foreground px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide uppercase sm:hidden">Model views</DropdownMenuLabel>
        <DropdownMenuItem :class="ITEM" @select="choose('matrix')">
          <Grid3x3Icon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Dependency matrix</span>
        </DropdownMenuItem>
        <DropdownMenuItem :class="ITEM" @select="choose('graph')">
          <NetworkIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Model graph</span>
        </DropdownMenuItem>
        <DropdownMenuItem :class="ITEM" @select="choose('tree')">
          <ListTreeIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Model tree</span>
        </DropdownMenuItem>
        <DropdownMenuItem v-if="props.requirements" :class="ITEM" @select="choose('requirements')">
          <ClipboardCheckIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Requirements</span>
        </DropdownMenuItem>
        <!-- The panels: checked while open, and pressed again they close. -->
        <DropdownMenuCheckboxItem :model-value="props.tags" :class="ITEM" @select="choose('tags')">
          <TagsIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Tags and perspectives</span>
          <span v-if="props.tags || props.tagged" class="bg-foreground ml-auto size-1.5 rounded-full" aria-hidden="true" />
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem :model-value="props.decisions" :class="ITEM" @select="choose('decisions')">
          <ScrollTextIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Decisions</span>
          <span v-if="props.decisions" class="bg-foreground ml-auto size-1.5 rounded-full" aria-hidden="true" />
        </DropdownMenuCheckboxItem>
        <template v-if="props.sequence">
          <DropdownMenuSeparator class="bg-border -mx-1 my-1 h-px" />
          <DropdownMenuItem :class="ITEM" @select="choose('sequence')">
            <ChartNoAxesGanttIcon class="text-muted-foreground size-4" aria-hidden="true" />
            <span class="font-medium">New sequence diagram</span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
  <NewSequenceDiagram v-model:open="sequenceOpen" :anchor="anchor" @add="(name) => emit('sequence', name)" />
</template>
