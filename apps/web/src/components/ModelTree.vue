<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ModelObject, TreeLine } from '@drillgram/model'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { treeShown } from '../session/modelViews'
import ModelTreeLine from './ModelTreeLine.vue'

// The model as a tree (J98; the book, ch. 12: a tree of the hierarchy with tooltips): the boxes as
// they stand in each other, and under a deployment node also what is deployed in it. Read-only:
// a press on a line opens the box on its diagram, selected. The filter keeps the lines that say a
// word, with the boxes they are in. What it says is session/modelViews.ts's.

const props = defineProps<{
  lines: TreeLine[]
  objects: readonly ModelObject[]
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ show: [id: string] }>()

const filter = ref('')
watch(open, () => (filter.value = ''))

const shown = computed(() => treeShown(props.lines, props.objects, filter.value))

function show(id: string) {
  open.value = false
  emit('show', id)
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[85vh] flex-col sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{{ shown.title }}</DialogTitle>
        <DialogDescription>{{ shown.about }}</DialogDescription>
      </DialogHeader>
      <Input v-model="filter" type="search" :aria-label="shown.filter.says" :placeholder="shown.filter.placeholder" autocomplete="off" class="h-9" />
      <p v-if="shown.none" class="text-muted-foreground text-sm">{{ shown.none }}</p>
      <ul v-else role="tree" aria-label="Model" class="min-h-0 overflow-y-auto text-sm">
        <template v-for="line in shown.lines" :key="line.key">
          <ModelTreeLine :line="line" :level="1" @show="show" />
        </template>
      </ul>
    </DialogContent>
  </Dialog>
</template>

