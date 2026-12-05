<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, PencilIcon, PlayIcon, SquareIcon, Trash2Icon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// The steps of a flow (J13), C4's dynamic diagram: a list in their order, each said with its
// number, to change, move and delete in place; a form to add one along a connection of the
// model; and "Play flow", which goes through them one by one. Every press is one change of the
// workspace (the editor dispatches it), so undo and the history know it.

export interface ShownStep {
  id: string
  number: number
  text: string
  technology?: string
  reverse: boolean
  /** Between which cards, in its direction: "Customer to Online Shop". */
  ends: string
}

const props = defineProps<{
  steps: ShownStep[]
  /**
   * The connections a step is offered along here (those of the box's diagrams), said as
   * "Customer to Online Shop: Places orders in".
   */
  along: { id: string; says: string }[]
  /** The other connections a step can go along, found only by a word (deep inside a box, say). */
  elsewhere?: { id: string; says: string }[]
  /** Looked at, not changed (J66): the steps can be played, not changed. */
  locked?: boolean
  /** The step being played, by its place in the order; none while the flow is not played. */
  playing?: number
}>()
const emit = defineEmits<{
  add: [connection: string, text: string, technology: string, reverse: boolean]
  edit: [step: string, text: string, technology: string, reverse: boolean]
  move: [step: string, position: number]
  remove: [step: string]
  play: [at: number | undefined]
}>()

// Adding: along which connection, which way round, and what the step says.
const connection = ref('')
const reverse = ref(false)
const text = ref('')
const technology = ref('')
const textField = ref<InstanceType<typeof Input>>()
/** The picker of the connection is open: a list to find one in by a word. */
const choosing = ref(false)
/** The word typed into the picker: only with one does it show the rest of the model. */
const query = ref('')
watch(choosing, () => (query.value = ''))
const offered = computed(() => [...props.along, ...(props.elsewhere ?? [])])
const chosen = computed(() => offered.value.find((option) => option.id === connection.value))

async function focusText() {
  await nextTick()
  const field = textField.value?.$el as HTMLInputElement | undefined
  field?.focus()
}

function choose(id: string) {
  connection.value = id
  choosing.value = false
  void focusText()
}
watch(
  () => offered.value.map((option) => option.id).join(' '),
  () => {
    if (!offered.value.some((option) => option.id === connection.value)) connection.value = props.along[0]?.id ?? ''
  },
  { immediate: true },
)

function add() {
  if (connection.value === '' || text.value.trim() === '') return
  emit('add', connection.value, text.value, technology.value, reverse.value)
  text.value = ''
  technology.value = ''
  reverse.value = false
}

/** A connection picked on the canvas (drawn from card to card): the next step goes along it. */
async function pick(id: string, back: boolean) {
  folded.value = false
  connection.value = id
  reverse.value = back
  await focusText()
}
defineExpose({ pick })

// Changing a step: its text, technology and way round, in its place in the list.
const editing = ref<string>()
const editText = ref('')
const editTechnology = ref('')
const editReverse = ref(false)

function startEditing(step: ShownStep) {
  editing.value = step.id
  editText.value = step.text
  editTechnology.value = step.technology ?? ''
  editReverse.value = step.reverse
}

function saveEditing() {
  if (editing.value === undefined || editText.value.trim() === '') return
  emit('edit', editing.value, editText.value, editTechnology.value, editReverse.value)
  editing.value = undefined
}

const now = computed(() => (props.playing === undefined ? undefined : props.steps[props.playing]))

/** Folded, the list leaves the canvas to the diagram (on a phone above all); what is played still shows. */
const folded = ref(false)
</script>

<template>
  <aside aria-label="Flow" class="bg-popover/90 flex w-80 flex-col gap-2 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur">
    <div class="flex items-center justify-between gap-2">
      <h3 class="font-semibold">
        <button
          type="button"
          class="hover:bg-accent -mx-1 flex items-center gap-1.5 rounded-md px-1"
          :aria-expanded="!folded"
          aria-controls="flow-steps-body"
          :title="folded ? 'Show the steps' : 'Fold the steps away'"
          @click="folded = !folded"
        >
          Steps
          <ChevronUpIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': folded }" aria-hidden="true" />
        </button>
      </h3>
      <Button
        v-if="playing === undefined"
        variant="outline"
        size="sm"
        :disabled="steps.length === 0"
        title="Play the flow step by step (arrow keys go on and back, Escape stops)"
        @click="emit('play', 0)"
      >
        <PlayIcon aria-hidden="true" />
        Play flow
      </Button>
    </div>

    <!-- Playing: the step that is on, said for who cannot see the canvas too. -->
    <div v-if="now" class="bg-accent/60 flex flex-col gap-1.5 rounded-lg p-2">
      <div role="status" aria-label="Flow step" aria-live="polite">
        <p class="text-muted-foreground text-xs">Step {{ now.number }} of {{ steps.length }}</p>
        <p class="font-medium break-words">
          {{ now.text }}<span v-if="now.technology" class="text-muted-foreground font-normal"> [{{ now.technology }}]</span>
        </p>
        <p class="text-muted-foreground text-xs">{{ now.ends }}</p>
      </div>
      <div class="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Previous step" title="Previous step (←)" :disabled="playing === 0" @click="emit('play', playing! - 1)">
          <ChevronLeftIcon aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next step"
          title="Next step (→)"
          :disabled="playing === steps.length - 1"
          @click="emit('play', playing! + 1)"
        >
          <ChevronRightIcon aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" class="ml-auto" aria-label="Stop playing" title="Stop playing (Escape)" @click="emit('play', undefined)">
          <SquareIcon aria-hidden="true" />
          Stop
        </Button>
      </div>
    </div>

    <div v-show="!folded" id="flow-steps-body" class="flex min-h-0 flex-col gap-2">
    <p v-if="steps.length === 0" class="text-muted-foreground">No steps yet. Add one along a connection below.</p>
    <ol v-else aria-label="Steps" class="-mx-1 flex max-h-72 min-h-0 flex-col gap-0.5 overflow-y-auto">
      <li
        v-for="(step, i) in steps"
        :key="step.id"
        class="rounded-md px-1 py-1"
        :class="{ 'bg-accent': playing === i }"
        :aria-current="playing === i ? 'step' : undefined"
      >
        <form
          v-if="editing === step.id && !locked"
          :aria-label="`Edit step ${step.number}`"
          class="flex flex-col gap-1.5"
          @submit.prevent="saveEditing"
          @keydown.esc="editing = undefined"
        >
          <Input v-model="editText" v-focus aria-label="Step text" autocomplete="off" class="h-8" />
          <Input v-model="editTechnology" aria-label="Step technology" placeholder="Technology" autocomplete="off" class="h-8" />
          <label class="text-muted-foreground flex items-center gap-2 text-xs">
            <input v-model="editReverse" type="checkbox" class="accent-primary size-3.5" />
            Reply: the other way
          </label>
          <div class="flex gap-1.5">
            <Button type="submit" size="sm" :disabled="editText.trim() === ''">Save step</Button>
            <Button type="button" size="sm" variant="ghost" @click="editing = undefined">Cancel</Button>
          </div>
        </form>
        <div v-else class="flex items-start gap-1.5">
          <div class="min-w-0 flex-1">
            <p class="break-words">
              <span class="font-medium tabular-nums">{{ step.number }}.</span>
              {{ step.text }}<span v-if="step.technology" class="text-muted-foreground"> [{{ step.technology }}]</span>
            </p>
            <p class="text-muted-foreground text-xs">{{ step.ends }}{{ step.reverse ? ' (reply)' : '' }}</p>
          </div>
          <div v-if="!locked" class="flex shrink-0 items-center">
            <Button variant="ghost" size="icon-sm" :aria-label="`Edit step ${step.number}`" title="Change the step" @click="startEditing(step)">
              <PencilIcon aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              :aria-label="`Move step ${step.number} up`"
              title="Earlier"
              :disabled="i === 0"
              @click="emit('move', step.id, i - 1)"
            >
              <ArrowUpIcon aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              :aria-label="`Move step ${step.number} down`"
              title="Later"
              :disabled="i === steps.length - 1"
              @click="emit('move', step.id, i + 1)"
            >
              <ArrowDownIcon aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Delete step ${step.number}`" title="Delete the step" @click="emit('remove', step.id)">
              <Trash2Icon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </li>
    </ol>

    <!-- While the flow is played the list is what counts: adding waits. -->
    <form v-if="!locked && playing === undefined" aria-label="Add step" class="flex flex-col gap-1.5 border-t pt-2" @submit.prevent="add">
      <p v-if="along.length === 0" class="text-muted-foreground text-xs">
        Nothing to go along yet: connect two boxes on a diagram of this box, then add the step here.
      </p>
      <template v-else>
        <label class="text-muted-foreground text-xs" for="flow-step-along">Along</label>
        <Popover v-model:open="choosing">
          <PopoverTrigger as-child>
            <button
              id="flow-step-along"
              type="button"
              role="combobox"
              :aria-expanded="choosing"
              aria-haspopup="listbox"
              class="border-input bg-background hover:bg-accent flex min-h-8 w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-sm"
              title="The connection the step goes along; draw from card to card on the canvas to pick one"
            >
              <span class="min-w-0 flex-1 break-words">{{ chosen?.says }}</span>
              <ChevronDownIcon class="size-4 shrink-0 opacity-50" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-(--reka-popover-trigger-width) min-w-72 p-0" @close-auto-focus.prevent>
            <Command v-model:search="query">
              <CommandInput placeholder="Find a connection" aria-label="Find a connection" />
              <CommandList aria-label="Connections" class="max-h-72">
                <CommandEmpty>No connection found.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    v-for="option in along"
                    :key="option.id"
                    :value="option.id"
                    :data-checked="option.id === connection"
                    class="items-start"
                    @select="choose(option.id)"
                  >
                    <span class="min-w-0 flex-1 break-words">{{ option.says }}</span>
                  </CommandItem>
                </CommandGroup>
                <!-- Always there, so the field's filter knows them; shown and reachable only for a word. -->
                <CommandGroup v-if="elsewhere?.length" v-show="query.trim() !== ''" heading="Elsewhere in the model">
                  <CommandItem
                    v-for="option in elsewhere"
                    :key="option.id"
                    :value="option.id"
                    :disabled="query.trim() === ''"
                    :data-checked="option.id === connection"
                    class="items-start"
                    @select="choose(option.id)"
                  >
                    <span class="min-w-0 flex-1 break-words">{{ option.says }}</span>
                  </CommandItem>
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <label class="text-muted-foreground flex items-center gap-2 text-xs">
          <input v-model="reverse" type="checkbox" class="accent-primary size-3.5" />
          Reply: the other way
        </label>
        <Input ref="textField" v-model="text" aria-label="Step text" placeholder="What happens: Submits the cart" autocomplete="off" class="h-8" />
        <Input v-model="technology" aria-label="Step technology" placeholder="Technology: HTTPS" autocomplete="off" class="h-8" />
        <Button type="submit" size="sm" :disabled="connection === '' || text.trim() === ''">Add step</Button>
      </template>
    </form>
    </div>
  </aside>
</template>
