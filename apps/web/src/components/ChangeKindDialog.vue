<script setup lang="ts">
import { computed } from 'vue'
import type { ModelObject } from '@drillgram/model'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { iconUrl } from '../composables/useTechIcons'
import { KIND_ICON, isKindOf } from './canvas/kinds'
import type { Shape, ShapeLibrary } from './canvas/kinds'
import ShapeGlyph from './canvas/ShapeGlyph.vue'

// "Change kind…" (a card's actions, #58, J122): the box becomes another kind and keeps its id,
// name, parts and lines. The kinds, found by typing: those of the libraries the workspace uses,
// grouped by library as "Add shape" shows them; what the box is now is marked and picks nothing.
const props = defineProps<{
  /** The box whose kind changes; none: closed. */
  box?: ModelObject
  /** The libraries to offer (`kindLibraries`). */
  libraries: ShapeLibrary[]
}>()
const emit = defineEmits<{ pick: [shape: Shape]; close: [] }>()

/** What a kind is called, read out and matched: its name and its library ("Container (C4)"), and ", now" for what the box is. */
const said = (shape: Shape, library: string, now: boolean) => `${shape.label} (${library})${now ? ', now' : ''}`
const groups = computed(() =>
  props.libraries.map((library) => ({
    name: library.name,
    // A box kept as drawn (J181) is no kind of ours yet: nothing is what it is now.
    shapes: library.shapes.map((shape) => ({ shape, now: props.box !== undefined && props.box.svg === undefined && isKindOf(props.box, shape) })),
  })),
)
</script>

<template>
  <CommandDialog
    :open="box !== undefined"
    :title="!box ? '' : box.svg ? `Convert &quot;${box.name}&quot; to a Drillgram shape` : `Change the kind of &quot;${box.name}&quot;`"
    :description="
      box?.svg
        ? 'Pick the shape it is. It keeps its name, place and lines, and is drawn as that shape from then on; undo takes it back to the drawing.'
        : 'Pick what it is. It keeps its name, parts and lines; what the new kind cannot carry goes, and undo takes it back.'
    "
    @update:open="(open: boolean) => open || emit('close')"
  >
    <CommandInput placeholder="Find a kind" aria-label="Find a kind" />
    <CommandList aria-label="Kinds">
      <CommandEmpty>No kind found.</CommandEmpty>
      <CommandGroup v-for="group in groups" :key="group.name" :heading="group.name">
        <CommandItem
          v-for="{ shape, now } in group.shapes"
          :key="shape.icon ?? shape.label"
          :value="said(shape, group.name, false)"
          :aria-label="said(shape, group.name, now)"
          :disabled="now"
          :aria-disabled="now || undefined"
          @select="emit('pick', shape)"
        >
          <span class="kind-chip grid size-6 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${shape.kind})` }">
            <img v-if="shape.icon" :src="iconUrl(shape.icon)" alt="" loading="lazy" class="size-4 rounded-sm bg-white object-contain p-px" />
            <ShapeGlyph v-else-if="shape.shape" :shape="shape.shape" />
            <component :is="KIND_ICON[shape.kind]" v-else class="size-3.5" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ shape.label }}</span>
          <span v-if="now" class="text-muted-foreground shrink-0 text-xs">Now</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
