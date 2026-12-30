<script setup lang="ts">
// One line of the model's tree (J98) and the lines under it: a tree item with its group, as
// WAI-ARIA's tree has them. A press opens the box on its diagram.
import type { ShownLine } from '../session/modelViews'

defineProps<{ line: ShownLine; level: number }>()
const emit = defineEmits<{ show: [id: string] }>()
</script>

<template>
  <li role="treeitem" :aria-level="level" :aria-expanded="line.children.length > 0 ? 'true' : undefined" class="flex flex-col">
    <button
      type="button"
      :aria-label="line.says"
      :title="line.about"
      class="hover:bg-accent focus-visible:bg-accent flex items-baseline gap-1.5 rounded-md py-0.5 pr-1.5 text-left outline-none"
      :style="{ paddingLeft: `${(level - 1) * 16 + 6}px` }"
      @click="emit('show', line.id)"
    >
      <span class="font-medium">{{ line.name }}</span>
      <span class="text-muted-foreground text-xs">[{{ line.type }}]</span>
      <span v-if="line.deployed" class="bg-muted text-muted-foreground rounded px-1 text-[10px]">deployed</span>
    </button>
    <ul v-if="line.children.length > 0" role="group">
      <ModelTreeLine v-for="child in line.children" :key="child.key" :line="child" :level="level + 1" @show="(id: string) => emit('show', id)" />
    </ul>
  </li>
</template>
