<script setup lang="ts">
import { computed } from 'vue'
import FormOptions from './FormOptions.vue'
import UmlRowsField from './UmlRowsField.vue'
import type { SysmlForm } from './canvas/sysmlForm'
import type { FormField } from '@/session/boxFormMenu'

// What a box says in SysML v2 (J140): a usage's type, multiplicity and direction, its short name, the rows
// of its compartments as SysML writes a feature, its doc. Each metaclass has its own parts, which
// `boxFormMenu` says with their words. Each field says its name over it (J176): a placeholder alone said
// nothing once typed over.
const props = defineProps<{ form: SysmlForm; fields: readonly FormField[] }>()
const emit = defineEmits<{ save: [] }>()

type Texts = Record<string, string>
const texts = computed(() => props.form as unknown as Texts)
const rows = computed(() => props.form as unknown as Record<string, string[]>)
const checks = computed(() => props.form as unknown as Record<string, boolean>)

/** What stands in one line, each with the room it takes there. */
const LINES: Record<string, { line: string; as: string }> = {
  type: { line: 'flex items-end gap-2', as: 'min-w-0 flex-1' },
  multiplicity: { line: 'flex items-end gap-2', as: 'w-20 shrink-0' },
  direction: { line: 'flex items-end gap-2', as: 'w-24 shrink-0' },
  via: { line: 'flex gap-2', as: 'min-w-0 flex-1' },
  receiver: { line: 'flex gap-2', as: 'min-w-0 flex-1' },
}
interface Shown extends FormField {
  part: string
  room?: string
}
/** Its fields but those that stand beside its kind, line by line. */
const shown = computed(() => {
  const all: { line?: string; fields: Shown[] }[] = []
  for (const field of props.fields) {
    const part = field.id.startsWith('sysml.') ? field.id.slice('sysml.'.length) : ''
    if (part === '' || part === 'metaclass' || part === 'isAbstract' || part === 'isParallel') continue
    const { line, as } = LINES[part] ?? {}
    const last = all.at(-1)
    if (line !== undefined && last?.line === line) last.fields.push({ ...field, part, room: as })
    else all.push({ line, fields: [{ ...field, part, room: as }] })
  }
  return all
})
const FIELD = 'border-input bg-background rounded-md border text-xs outline-none focus-visible:ring-2'
</script>

<template>
  <!-- Some kinds say no more than their name: a start, a done. -->
  <div v-if="shown.length > 0" role="group" aria-label="SysML" class="flex flex-col gap-2">
    <div v-for="{ line, fields: together } in shown" :key="together[0]!.id" :class="line ?? 'contents'">
      <template v-for="{ id, part, as, label, hint, row, choices, room } in together" :key="id">
        <UmlRowsField v-if="as === 'rows'" v-model="rows[part]!" :label="label" :row="row ?? ''" :placeholder="hint ?? ''" @save="emit('save')" />
        <label v-else-if="as === 'check'" class="flex items-center gap-2 text-xs">
          <input v-model="checks[part]" type="checkbox" :aria-label="label" />
          {{ label }}
        </label>
        <label v-else class="flex flex-col gap-1" :class="room">
          <span class="field-label">{{ label }}</span>
          <select v-if="as === 'choice'" v-model="texts[part]" :aria-label="label" class="form-select h-8 py-0 text-xs">
            <FormOptions :choices="choices" />
          </select>
          <!-- Enter makes a new line in it, so Ctrl or Cmd with Enter saves. -->
          <textarea v-else-if="as === 'lines'" v-model="texts[part]" :aria-label="label" :placeholder="hint" rows="2" autocomplete="off" :class="[FIELD, 'px-2 py-1.5', part === 'expression' && 'font-mono']" @keydown.enter.ctrl.prevent="emit('save')" @keydown.enter.meta.prevent="emit('save')" />
          <input v-else v-model="texts[part]" :aria-label="label" :placeholder="hint" autocomplete="off" :class="[FIELD, 'h-8 px-2']" />
        </label>
      </template>
    </div>
  </div>
</template>
