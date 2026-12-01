<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { PlusIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'

// One compartment of a UML classifier in its form (J89): its attributes, its operations or its
// literals, a row each, written as UML writes them (`-id: UUID`, `+place(): Boolean`). Made for
// the keyboard as the columns of a table are (ColumnsField.vue, J56): Enter in a row makes the
// next and puts the cursor there, Backspace in an empty row takes it away, and lines pasted into
// a row become rows.
const rows = defineModel<string[]>({ required: true })
const props = defineProps<{
  /** The compartment: "Attributes". */
  label: string
  /** One row of it: "Attribute". */
  row: string
  placeholder: string
}>()
const emit = defineEmits<{ save: [] }>()

const fields = ref<HTMLInputElement[]>([])
const focus = async (at: number) => {
  await nextTick()
  fields.value[at]?.focus()
}

function addAfter(at: number) {
  rows.value.splice(at + 1, 0, '')
  focus(at + 1)
}

function remove(at: number) {
  rows.value.splice(at, 1)
  focus(Math.max(0, at - 1))
}

function onEnter(event: KeyboardEvent, at: number) {
  // With Ctrl or Cmd the form is saved, as from its text field.
  if (event.ctrlKey || event.metaKey) emit('save')
  else addAfter(at)
}

function onBackspace(event: KeyboardEvent, at: number) {
  if (rows.value[at] !== '') return
  event.preventDefault()
  remove(at)
}

/** Several lines pasted into a row: each a row, in place of this one when it is empty. */
function onPaste(event: ClipboardEvent, at: number) {
  const lines = (event.clipboardData?.getData('text/plain') ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length < 2) return
  event.preventDefault()
  const empty = rows.value[at] === ''
  rows.value.splice(empty ? at : at + 1, empty ? 1 : 0, ...lines)
  focus((empty ? at : at + 1) + lines.length - 1)
}
</script>

<template>
  <!-- `min-w-0`: a fieldset is as wide as its content at least, and would reach out of the form. -->
  <fieldset role="group" :aria-label="props.label" class="flex min-w-0 flex-col gap-1">
    <legend class="text-muted-foreground mb-1 text-xs">{{ props.label }}</legend>
    <div class="flex max-h-40 flex-col gap-1 overflow-y-auto pr-0.5">
      <div v-for="(_, at) in rows" :key="at" class="flex items-center gap-1">
        <input
          ref="fields"
          v-model="rows[at]"
          :aria-label="props.row"
          :placeholder="props.placeholder"
          autocomplete="off"
          spellcheck="false"
          class="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2 font-mono text-xs outline-none focus-visible:ring-2"
          @keydown.enter.prevent="onEnter($event, at)"
          @keydown.backspace="onBackspace($event, at)"
          @paste="onPaste($event, at)"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          class="text-muted-foreground shrink-0"
          :aria-label="`Remove the ${props.row.toLowerCase()} ${rows[at] || at + 1}`"
          :title="`Remove this ${props.row.toLowerCase()}`"
          @click="remove(at)"
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
    </div>
    <Button type="button" variant="ghost" size="sm" class="text-muted-foreground self-start" @click="addAfter(rows.length - 1)">
      <PlusIcon aria-hidden="true" />
      Add {{ props.row.toLowerCase() }}
    </Button>
  </fieldset>
</template>
