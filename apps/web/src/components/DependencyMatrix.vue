<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// The dependency matrix (J88), as MagicDraw's: the boxes of the box that is open, or of the
// Overview, as rows and as columns; a cell says how many connections go from its row to its
// column, its parts' included. Its tooltip lists them, a press lists them under the matrix.
// Read-only: nothing in it changes the workspace.

export interface MatrixCellShown {
  from: string
  to: string
  /** Each connection in words: "API to Database: Reads from [SQL]". */
  lines: string[]
}

const props = defineProps<{
  /** What it is the matrix of: "Online Shop", "Overview". */
  title: string
  boxes: { id: string; name: string }[]
  cells: MatrixCellShown[]
}>()
const open = defineModel<boolean>('open', { required: true })

const hideEmpty = ref(false)
/** The cell pressed last, whose connections are listed. */
const picked = ref<string>()
watch(open, () => (picked.value = undefined))

const keyOf = (from: string, to: string) => `${from} ${to}`
const byKey = computed(() => new Map(props.cells.map((cell) => [keyOf(cell.from, cell.to), cell])))
const rows = computed(() => (hideEmpty.value ? props.boxes.filter((box) => props.cells.some((cell) => cell.from === box.id)) : props.boxes))
const columns = computed(() => (hideEmpty.value ? props.boxes.filter((box) => props.cells.some((cell) => cell.to === box.id)) : props.boxes))
const nameOf = (id: string) => props.boxes.find((box) => box.id === id)?.name ?? id

const counted = (n: number) => `${n} ${n === 1 ? 'connection' : 'connections'}`
const cellLabel = (cell: MatrixCellShown) => `${counted(cell.lines.length)} from ${nameOf(cell.from)} to ${nameOf(cell.to)}`
const pickedCell = computed(() => (picked.value === undefined ? undefined : byKey.value.get(picked.value)))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>Dependency matrix: {{ title }}</DialogTitle>
        <DialogDescription>
          How many connections go from each box in a row to each box in a column, its parts' included. Read-only.
        </DialogDescription>
      </DialogHeader>
      <label class="text-muted-foreground flex items-center gap-2 text-xs">
        <input v-model="hideEmpty" type="checkbox" class="accent-primary size-3.5" />
        Hide empty rows and columns
      </label>
      <p v-if="boxes.length === 0" class="text-muted-foreground">No boxes here yet.</p>
      <div v-else class="max-h-[55vh] overflow-auto">
        <table class="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <td class="bg-popover sticky top-0 left-0 z-20" />
              <th
                v-for="column in columns"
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
                v-for="column in columns"
                :key="column.id"
                class="size-9 border-r border-b text-center"
                :class="{ 'bg-muted': row.id === column.id }"
              >
                <template v-if="byKey.get(keyOf(row.id, column.id))">
                  <button
                    type="button"
                    class="hover:bg-accent size-full rounded font-semibold tabular-nums"
                    :class="{ 'bg-accent': picked === keyOf(row.id, column.id) }"
                    :aria-label="cellLabel(byKey.get(keyOf(row.id, column.id))!)"
                    :aria-pressed="picked === keyOf(row.id, column.id)"
                    :title="byKey.get(keyOf(row.id, column.id))!.lines.join('\n')"
                    @click="picked = keyOf(row.id, column.id)"
                  >
                    {{ byKey.get(keyOf(row.id, column.id))!.lines.length }}
                  </button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="pickedCell" class="flex flex-col gap-1">
        <p class="text-xs font-medium">Connections from {{ nameOf(pickedCell.from) }} to {{ nameOf(pickedCell.to) }}</p>
        <ul :aria-label="`Connections from ${nameOf(pickedCell.from)} to ${nameOf(pickedCell.to)}`" class="flex flex-col gap-0.5">
          <li v-for="(line, i) in pickedCell.lines" :key="i">{{ line }}</li>
        </ul>
      </div>
    </DialogContent>
  </Dialog>
</template>
