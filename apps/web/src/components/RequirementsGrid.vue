<script setup lang="ts">
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { SysmlRequirementRow } from '@drillgram/model'

// The grid of requirements (SysML 5/10), a table as the dependency matrix (J88) is one: every
// requirement of the workspace, an owner before what is nested in it (indented), with its id, its
// name, its text and what satisfies and verifies it. Read-only: a name pressed opens the
// requirement on its diagram, as the model tree does (J98).

defineProps<{ rows: SysmlRequirementRow[] }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ show: [id: string] }>()

const names = (ends: { name: string }[]) => ends.map((end) => end.name).join(', ')
function show(id: string) {
  open.value = false
  emit('show', id)
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>Requirements</DialogTitle>
        <DialogDescription>Every SysML requirement of the workspace with its id and text, and what satisfies and verifies it. Read-only.</DialogDescription>
      </DialogHeader>
      <p v-if="rows.length === 0" class="text-muted-foreground">No requirements yet.</p>
      <div v-else class="max-h-[60vh] overflow-auto">
        <table aria-label="Requirements" class="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th v-for="column in ['Id', 'Name', 'Text', 'Satisfied by', 'Verified by']" :key="column" scope="col" class="bg-popover text-muted-foreground sticky top-0 z-10 border-b px-2 py-1 text-left align-bottom font-medium">
                {{ column }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" class="align-top">
              <td class="border-b px-2 py-1 font-mono whitespace-nowrap">{{ row.shortName ?? '' }}</td>
              <td class="border-b px-2 py-1" :style="{ paddingLeft: `${0.5 + row.depth}rem` }">
                <button type="button" class="hover:bg-accent rounded px-1 text-left font-medium" :title="`Show ${row.name} on its diagram`" @click="show(row.id)">{{ row.name }}</button>
              </td>
              <td class="border-b px-2 py-1 whitespace-pre-line">{{ row.text ?? '' }}</td>
              <td class="border-b px-2 py-1">{{ names(row.satisfiedBy) }}</td>
              <td class="border-b px-2 py-1">{{ names(row.verifiedBy) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </DialogContent>
  </Dialog>
</template>
