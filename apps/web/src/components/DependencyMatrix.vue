<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DependencyMatrix, Workspace } from '@drillgram/model'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { matrixShown } from '../session/modelViews'
import type { MatrixCell } from '../session/modelViews'

// The dependency matrix (J88), as MagicDraw's: the boxes of the box that is open, or of the
// Overview, as rows and as columns; a cell says how many connections go from its row to its
// column, its parts' included. Its tooltip lists them, a press lists them under the matrix.
// Read-only: nothing in it changes the workspace. What it says is session/modelViews.ts's.

const props = defineProps<{
  workspace: Workspace
  /** What it is the matrix of: the box that is open, or the Overview. */
  matrix: DependencyMatrix
}>()
const open = defineModel<boolean>('open', { required: true })

const hideEmpty = ref(false)
const shown = computed(() => matrixShown(props.workspace, props.matrix, hideEmpty.value))
/** Its rows with the cell, if any, under each column. */
const rows = computed(() => shown.value.rows.map((row) => ({ ...row, under: new Map(row.cells.map((cell) => [cell.column, cell])) })))
/** The cell pressed last, whose connections are listed. */
const picked = ref<{ from: string; to: string }>()
watch(open, () => (picked.value = undefined))
const isPicked = (from: string, cell: MatrixCell) => picked.value?.from === from && picked.value.to === cell.to
const pickedCell = computed(() => shown.value.rows.flatMap((row) => row.cells.filter((cell) => isPicked(row.id, cell)))[0])
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{{ shown.title }}</DialogTitle>
        <DialogDescription>{{ shown.about }}</DialogDescription>
      </DialogHeader>
      <label class="text-muted-foreground flex items-center gap-2 text-xs">
        <input v-model="hideEmpty" type="checkbox" class="accent-primary size-3.5" />
        {{ shown.hides }}
      </label>
      <p v-if="shown.none" class="text-muted-foreground">{{ shown.none }}</p>
      <div v-else class="max-h-[55vh] overflow-auto">
        <table class="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <td class="bg-popover sticky top-0 left-0 z-20" />
              <th
                v-for="column in shown.columns"
                :key="column.id"
                scope="col"
                class="bg-popover text-muted-foreground sticky top-0 z-10 max-w-28 border-b px-2 py-1 text-left align-bottom font-medium break-words"
              >
                {{ column.name }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <th scope="row" class="bg-popover text-muted-foreground sticky left-0 z-10 max-w-40 border-r px-2 py-1 text-left font-medium break-words">
                {{ row.name }}
              </th>
              <td
                v-for="(column, at) in shown.columns"
                :key="column.id"
                class="size-9 border-r border-b text-center"
                :class="{ 'bg-muted': at === row.own }"
              >
                <template v-for="cell in [row.under.get(at)]" :key="cell?.to">
                  <button
                    v-if="cell"
                    type="button"
                    class="hover:bg-accent size-full rounded font-semibold tabular-nums"
                    :class="{ 'bg-accent': isPicked(row.id, cell) }"
                    :aria-label="cell.says"
                    :aria-pressed="isPicked(row.id, cell)"
                    :title="cell.lines.join('\n')"
                    @click="picked = { from: row.id, to: cell.to }"
                  >
                    {{ cell.count }}
                  </button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="pickedCell" class="flex flex-col gap-1">
        <p class="text-xs font-medium">{{ pickedCell.title }}</p>
        <ul :aria-label="pickedCell.title" class="flex flex-col gap-0.5">
          <li v-for="(line, i) in pickedCell.lines" :key="i">{{ line }}</li>
        </ul>
      </div>
    </DialogContent>
  </Dialog>
</template>
