<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ModelObject, TreeLine } from '@drillgram/model'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { KIND_LABEL, cardType } from './canvas/kinds'
import ModelTreeLine from './ModelTreeLine.vue'
import type { ShownLine } from './ModelTreeLine.vue'

// The model as a tree (J98; the book, ch. 12: a tree of the hierarchy with tooltips): the boxes as
// they stand in each other, and under a deployment node also what is deployed in it. Read-only:
// a press on a line opens the box on its diagram, selected. The filter keeps the lines that say a
// word, with the boxes they are in.

const props = defineProps<{
  lines: TreeLine[]
  objects: readonly ModelObject[]
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ show: [id: string] }>()

const filter = ref('')
watch(open, () => (filter.value = ''))

const byId = computed(() => new Map(props.objects.map((object) => [object.id, object])))
const typeOf = (object: ModelObject) => cardType({ kind: object.kind, external: object.external === true, technology: object.technology }) || KIND_LABEL[object.kind]

/** The lines as they are drawn: those that say the word, or hold one that does. */
const shown = computed<ShownLine[]>(() => {
  const word = filter.value.trim().toLowerCase()
  const keep = (lines: readonly TreeLine[], path: string): ShownLine[] =>
    lines.flatMap((line) => {
      const object = byId.value.get(line.id)
      if (!object) return []
      const key = `${path}/${line.id}${line.deployed ? '@' : ''}`
      const children = keep(line.children, key)
      const type = typeOf(object)
      const says = word === '' || `${object.name} ${type}`.toLowerCase().includes(word)
      if (!says && children.length === 0) return []
      return [{ key, id: line.id, name: object.name, type, ...(object.description && { description: object.description }), deployed: line.deployed === true, children }]
    })
  return keep(props.lines, '')
})

function show(id: string) {
  open.value = false
  emit('show', id)
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[85vh] flex-col sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Model tree</DialogTitle>
        <DialogDescription>Every box as it stands in the others, and what is deployed in each node. Press one to open it on its diagram. Read-only.</DialogDescription>
      </DialogHeader>
      <Input v-model="filter" type="search" aria-label="Filter" placeholder="Filter by name, kind or technology" autocomplete="off" class="h-9" />
      <p v-if="shown.length === 0" class="text-muted-foreground text-sm">{{ lines.length === 0 ? 'No boxes in the model yet.' : 'Nothing says that.' }}</p>
      <ul v-else role="tree" aria-label="Model" class="min-h-0 overflow-y-auto text-sm">
        <template v-for="line in shown" :key="line.key">
          <ModelTreeLine :line="line" :level="1" @show="show" />
        </template>
      </ul>
    </DialogContent>
  </Dialog>
</template>

