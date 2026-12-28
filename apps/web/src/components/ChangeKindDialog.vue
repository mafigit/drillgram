<script setup lang="ts">
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { iconUrl } from '../composables/useTechIcons'
import { KIND_WORDS } from '../session/shapeMenus'
import type { KindMenu } from '../session/shapeMenus'
import { KIND_ICON } from './canvas/kinds'
import type { Shape } from './canvas/kinds'
import ShapeGlyph from './canvas/ShapeGlyph.vue'

// "Change kind…" (a card's actions, #58, J122): the box becomes another kind and keeps its id,
// name, parts and lines. The kinds, found by typing: those of the libraries the workspace uses,
// grouped by library as "Add shape" shows them; what the box is now is marked and picks nothing.
// What it offers and says is `kindMenu`'s, which the core has too, for the native apps.
defineProps<{
  /** What it offers for the box whose kind changes; none: closed. */
  menu?: KindMenu
}>()
const emit = defineEmits<{ pick: [shape: Shape]; close: [] }>()
</script>

<template>
  <CommandDialog
    :open="menu !== undefined"
    :title="menu?.title ?? ''"
    :description="menu?.says"
    @update:open="(open: boolean) => open || emit('close')"
  >
    <CommandInput :placeholder="KIND_WORDS.search" :aria-label="KIND_WORDS.search" />
    <CommandList :aria-label="KIND_WORDS.list">
      <CommandEmpty>{{ KIND_WORDS.none }}</CommandEmpty>
      <CommandGroup v-for="group in menu?.groups" :key="group.name" :heading="group.name">
        <CommandItem
          v-for="shape in group.shapes"
          :key="shape.icon ?? shape.label"
          :value="shape.says"
          :aria-label="shape.now ? `${shape.says}, now` : shape.says"
          :disabled="shape.now"
          :aria-disabled="shape.now || undefined"
          @select="emit('pick', shape)"
        >
          <span class="kind-chip grid size-6 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${shape.kind})` }">
            <img v-if="shape.icon" :src="iconUrl(shape.icon)" alt="" loading="lazy" class="size-4 rounded-sm bg-white object-contain p-px" />
            <ShapeGlyph v-else-if="shape.shape" :shape="shape.shape" />
            <component :is="KIND_ICON[shape.kind]" v-else class="size-3.5" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ shape.label }}</span>
          <span v-if="shape.now" class="text-muted-foreground shrink-0 text-xs">{{ KIND_WORDS.now }}</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>
