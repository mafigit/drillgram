<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Trash2Icon } from '@lucide/vue'
import { TIMELINE_STYLES, TIMELINE_STYLE_LABEL } from '@drillgram/model'
import type { TimelineStyle } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// What a timing diagram (J115) adds to the list beside the canvas (InteractionPanel.vue's slot):
// how each lifeline's band is drawn, its state changes in the order of time with a form to add
// one, and its constraints with a form to add one. Every press is one change of the workspace (the
// editor dispatches it), so undo and the history know it. On the canvas the same is done by hand:
// a state change dragged to another time, selected and deleted with Delete.

export interface ShownStateChange {
  id: string
  lifeline: string
  at: number
  state: string
}

export interface ShownConstraint {
  id: string
  lifeline: string
  from: number
  to?: number
  text: string
}

const props = defineProps<{
  lifelines: { id: string; name: string; style: TimelineStyle }[]
  stateChanges: ShownStateChange[]
  constraints: ShownConstraint[]
  /** Looked at, not changed (J66). */
  locked?: boolean
}>()
const emit = defineEmits<{
  style: [lifeline: string, style: TimelineStyle]
  addStateChange: [change: { lifeline: string; at: number; state: string }]
  removeStateChange: [id: string]
  addConstraint: [constraint: { lifeline: string; from: number; to?: number; text: string }]
  removeConstraint: [id: string]
}>()

const nameOf = (id: string) => props.lifelines.find((l) => l.id === id)?.name ?? id
/** A time as a field gives it: a number, 0 or more; else none. */
const time = (value: number | string) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)

// Adding a state change: whose, when, which state.
const lifeline = ref('')
const at = ref<number | ''>('')
const state = ref('')
// Adding a constraint: whose, from when, to when (none: at one time), what it says.
const constrained = ref('')
const from = ref<number | ''>('')
const to = ref<number | ''>('')
const text = ref('')
watch(
  () => props.lifelines.map((l) => l.id).join(' '),
  () => {
    const ids = props.lifelines.map((l) => l.id)
    if (!ids.includes(lifeline.value)) lifeline.value = ids[0] ?? ''
    if (!ids.includes(constrained.value)) constrained.value = ids[0] ?? ''
  },
  { immediate: true },
)
const canAddChange = computed(() => lifeline.value !== '' && time(at.value) !== undefined && state.value.trim() !== '')
function addStateChange() {
  const when = time(at.value)
  if (!canAddChange.value || when === undefined) return
  emit('addStateChange', { lifeline: lifeline.value, at: when, state: state.value })
  state.value = ''
}
const canAddConstraint = computed(() => {
  const start = time(from.value)
  const end = to.value === '' ? undefined : time(to.value)
  return constrained.value !== '' && start !== undefined && (to.value === '' || (end !== undefined && end >= start)) && text.value.trim() !== ''
})
function addConstraint() {
  const start = time(from.value)
  if (!canAddConstraint.value || start === undefined) return
  const end = to.value === '' ? undefined : time(to.value)
  emit('addConstraint', { lifeline: constrained.value, from: start, ...(end !== undefined && { to: end }), text: text.value })
  // The next is often a time constraint, or a duration of its own: no end carried over.
  to.value = ''
  text.value = ''
}
const constraintSaid = (c: ShownConstraint) => (c.to === undefined ? `at ${c.from}` : `from ${c.from} to ${c.to}`)
</script>

<template>
  <section aria-label="Timing" class="flex flex-col gap-2">
    <h4 class="text-muted-foreground text-xs font-medium">Timelines</h4>
    <ul aria-label="Timelines" class="flex flex-col gap-1">
      <li v-for="l in lifelines" :key="l.id" class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate">{{ l.name }}</span>
        <select
          :value="l.style"
          :aria-label="`Timeline of ${l.name}`"
          class="form-select h-8 w-36"
          :disabled="locked"
          title="A state line: a level for each state. A value lifeline: its value between crossings."
          @change="emit('style', l.id, ($event.target as HTMLSelectElement).value as TimelineStyle)"
        >
          <option v-for="s in TIMELINE_STYLES" :key="s" :value="s">{{ TIMELINE_STYLE_LABEL[s] }}</option>
        </select>
      </li>
    </ul>

    <h4 class="text-muted-foreground border-t pt-2 text-xs font-medium">State changes</h4>
    <p v-if="stateChanges.length === 0" class="text-muted-foreground">No state changes yet. From a time on, a lifeline is in a state: add one below.</p>
    <ol v-else aria-label="State changes" class="-mx-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto">
      <li v-for="change in stateChanges" :key="change.id" class="flex items-center gap-1.5 rounded-md px-1 py-0.5">
        <p class="min-w-0 flex-1 break-words">
          <span class="font-medium tabular-nums">{{ change.at }}</span>
          {{ nameOf(change.lifeline) }} is {{ change.state }}
        </p>
        <Button
          v-if="!locked"
          variant="ghost"
          size="icon-sm"
          :aria-label="`Delete state ${change.state} of ${nameOf(change.lifeline)} at ${change.at}`"
          title="Delete the state change"
          @click="emit('removeStateChange', change.id)"
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </li>
    </ol>
    <form v-if="!locked && lifelines.length > 0" aria-label="Add state change" class="flex flex-col gap-1.5" @submit.prevent="addStateChange">
      <div class="grid grid-cols-2 gap-1.5">
        <select v-model="lifeline" aria-label="Lifeline" class="form-select h-8" title="The lifeline whose state changes">
          <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <Input v-model.number="at" type="number" min="0" step="any" aria-label="At" placeholder="At: 0" class="h-8" />
      </div>
      <Input v-model="state" aria-label="State" placeholder="The state it enters: Waiting" autocomplete="off" class="h-8" />
      <Button type="submit" size="sm" :disabled="!canAddChange">Add state change</Button>
    </form>

    <h4 class="text-muted-foreground border-t pt-2 text-xs font-medium">Constraints</h4>
    <ul v-if="constraints.length > 0" aria-label="Constraints" class="-mx-1 flex flex-col gap-0.5">
      <li v-for="c in constraints" :key="c.id" class="flex items-center gap-1.5 rounded-md px-1 py-0.5">
        <p class="min-w-0 flex-1 break-words">
          <span class="font-mono">{{ c.text }}</span>
          <span class="text-muted-foreground"> {{ nameOf(c.lifeline) }}, {{ constraintSaid(c) }}</span>
        </p>
        <Button
          v-if="!locked"
          variant="ghost"
          size="icon-sm"
          :aria-label="`Delete constraint ${c.text} of ${nameOf(c.lifeline)}`"
          title="Delete the constraint"
          @click="emit('removeConstraint', c.id)"
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </li>
    </ul>
    <form v-if="!locked && lifelines.length > 0" aria-label="Add constraint" class="flex flex-col gap-1.5" @submit.prevent="addConstraint">
      <select v-model="constrained" aria-label="Lifeline" class="form-select h-8" title="The lifeline it stands over">
        <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
      </select>
      <div class="grid grid-cols-2 gap-1.5">
        <Input v-model.number="from" type="number" min="0" step="any" aria-label="From" placeholder="From: 0" class="h-8" />
        <Input v-model.number="to" type="number" min="0" step="any" aria-label="To" placeholder="To (a duration)" class="h-8" />
      </div>
      <Input v-model="text" aria-label="Constraint" placeholder="{t..t+3}" autocomplete="off" class="h-8" />
      <Button type="submit" size="sm" :disabled="!canAddConstraint">Add constraint</Button>
    </form>
  </section>
</template>
