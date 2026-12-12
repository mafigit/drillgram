<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { SysmlView, SysmlViewChange, SysmlViewMetaclass } from '@drillgram/model'

// A SysML view's own data, edited after it is made (SysML 8/10, J147): whether it is a view or a
// view def, its doc and aliases (#103), its filters and the viewpoints it satisfies, one a line, as
// SysML writes them after `alias` and `filter` and as statements, and the box it is a view of
// (moved there, its text with it). In "Notation", below the notations, on
// a view with SysML data. Saving reads them where the parser is, off the page's thread: a line
// that does not read is said at its field; else the filters decide the boxes on the view, and the
// export writes the change into the text.
const props = defineProps<{
  sysml: SysmlView
  /** While the edit is read: the button keeps its spinner, the form says it is busy. */
  busy?: boolean
  /** What of the last save did not read, for its field. */
  problem?: { field: 'filters' | 'viewpoints' | 'aliases'; problem: string }
  locked?: boolean
  /** The box the view is of (none: the Overview), and the boxes it can move into (SysML 8/10). */
  scope?: string
  boxes: { id: string; name: string }[]
  /** Why it cannot become a view def (#103: one that exposes boxes); it can where nothing is said. */
  defProblem?: string
}>()
const emit = defineEmits<{ save: [change: SysmlViewChange, into: string | null | undefined] }>()

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter((line) => line !== '')
const filters = ref('')
const viewpoints = ref('')
const aliases = ref('')
const doc = ref('')
const metaclass = ref<SysmlViewMetaclass>('ViewUsage')
const owner = ref('')
watch(
  () => props.sysml,
  (sysml) => {
    metaclass.value = sysml.metaclass
    doc.value = sysml.doc ?? ''
    aliases.value = (sysml.aliases ?? []).join('\n')
    filters.value = (sysml.filters ?? []).join('\n')
    viewpoints.value = (sysml.viewpoints ?? []).join('\n')
  },
  { immediate: true },
)
watch(
  () => props.scope,
  (scope) => (owner.value = scope ?? ''),
  { immediate: true },
)

const same = (a: readonly string[], b: readonly string[] | undefined) => JSON.stringify(a) === JSON.stringify(b ?? [])
const moved = computed(() => owner.value !== (props.scope ?? ''))
const docChanged = computed(() => doc.value.trim() !== (props.sysml.doc ?? ''))
const changed = computed(
  () =>
    moved.value ||
    metaclass.value !== props.sysml.metaclass ||
    docChanged.value ||
    !same(lines(aliases.value), props.sysml.aliases) ||
    !same(lines(filters.value), props.sysml.filters) ||
    !same(lines(viewpoints.value), props.sysml.viewpoints),
)

/** Saves what changed; `into`: the box it moves into, null for the Overview, undefined where it stays. */
function save() {
  if (!changed.value || props.busy) return
  const change: SysmlViewChange = {}
  if (metaclass.value !== props.sysml.metaclass) change.metaclass = metaclass.value
  if (docChanged.value) change.doc = doc.value.trim() === '' ? null : doc.value.trim()
  if (!same(lines(aliases.value), props.sysml.aliases)) change.aliases = lines(aliases.value)
  if (!same(lines(filters.value), props.sysml.filters)) change.filters = lines(filters.value)
  if (!same(lines(viewpoints.value), props.sysml.viewpoints)) change.viewpoints = lines(viewpoints.value)
  emit('save', change, moved.value ? owner.value || null : undefined)
}
</script>

<template>
  <form aria-label="SysML view" class="flex flex-col gap-1.5 border-t pt-2 text-xs" :aria-busy="busy" @submit.prevent="save">
    <label class="text-muted-foreground flex flex-col gap-1">
      Is a
      <select v-model="metaclass" aria-label="Is a" class="border-input bg-background text-foreground h-8 rounded-md border px-2 text-xs" :disabled="locked">
        <option value="ViewUsage">view</option>
        <option value="ViewDefinition" :disabled="defProblem !== undefined" :title="defProblem">view def</option>
      </select>
    </label>
    <label class="text-muted-foreground flex flex-col gap-1">
      Doc
      <Textarea v-model="doc" aria-label="Doc" rows="2" placeholder="What the view shows" class="text-foreground min-h-0 text-xs" :disabled="locked" />
    </label>
    <label class="text-muted-foreground flex flex-col gap-1">
      Aliases, one a line
      <Textarea
        v-model="aliases"
        aria-label="Aliases"
        rows="1"
        placeholder="Eng for Car::engine"
        class="text-foreground min-h-0 font-mono text-xs"
        :disabled="locked"
        :aria-invalid="problem?.field === 'aliases' || undefined"
        :aria-describedby="problem?.field === 'aliases' ? 'sysml-view-problem' : undefined"
      />
    </label>
    <p v-if="problem?.field === 'aliases'" id="sysml-view-problem" class="text-destructive leading-snug">{{ problem.problem }}</p>
    <label class="text-muted-foreground flex flex-col gap-1">
      Filters, one a line
      <Textarea
        v-model="filters"
        aria-label="Filters"
        rows="2"
        placeholder="@Safety and (as Safety).isMandatory"
        class="text-foreground min-h-0 font-mono text-xs"
        :disabled="locked"
        :aria-invalid="problem?.field === 'filters' || undefined"
        :aria-describedby="problem?.field === 'filters' ? 'sysml-view-problem' : undefined"
      />
    </label>
    <p v-if="problem?.field === 'filters'" id="sysml-view-problem" class="text-destructive leading-snug">{{ problem.problem }}</p>
    <label class="text-muted-foreground flex flex-col gap-1">
      Viewpoints, one a line
      <Textarea
        v-model="viewpoints"
        aria-label="Viewpoints"
        rows="2"
        placeholder="satisfy requirement s : Structure;"
        class="text-foreground min-h-0 font-mono text-xs"
        :disabled="locked"
        :aria-invalid="problem?.field === 'viewpoints' || undefined"
        :aria-describedby="problem?.field === 'viewpoints' ? 'sysml-view-problem' : undefined"
      />
    </label>
    <p v-if="problem?.field === 'viewpoints'" id="sysml-view-problem" class="text-destructive leading-snug">{{ problem.problem }}</p>
    <!-- The box it is a view of: moved there, in the text too. -->
    <label class="text-muted-foreground flex flex-col gap-1">
      A view of
      <select v-model="owner" aria-label="A view of" class="border-input bg-background text-foreground h-8 rounded-md border px-2 text-xs" :disabled="locked">
        <option value="">The Overview</option>
        <option v-for="box in boxes" :key="box.id" :value="box.id">{{ box.name }}</option>
      </select>
    </label>
    <Button type="submit" size="sm" class="self-end" :disabled="locked || busy || !changed" :aria-busy="busy" :title="changed ? undefined : 'Nothing changed'">
      <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
      Save the view
    </Button>
  </form>
</template>
