<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ActivityIcon, ArrowDownIcon, ArrowUpIcon, ChevronUpIcon, NetworkIcon, PencilIcon, PlusIcon, Trash2Icon, ZoomInIcon } from '@lucide/vue'
import { INTERACTION_DIAGRAM, INTERACTION_NOTATIONS, INTERACTION_OPERATORS, MESSAGE_KINDS, MESSAGE_KIND_LABEL } from '@drillgram/model'
import type { InteractionNotation, InteractionOperator, MessageKind } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'

// A UML sequence diagram's messages and combined fragments (J107), beside the canvas as a flow's
// steps are (FlowSteps.vue): the messages in their rows, each said with its number, to change,
// move and delete in place; a form to add one from lifeline to lifeline; the fragments, to change
// their guards or delete them; a form to put a fragment around messages. Every press is one
// change of the workspace (the editor dispatches it), so undo and the history know it. The
// canvas does the same by hand: drag a message or a lifeline, select one and press Delete.
// On a communication diagram (J112) the same list says each message by its number by nesting.
// On a timing diagram (J115) a message is sent at a time, and its state changes and constraints
// (TimingPanel.vue, in the slot) come first.

export interface ShownMessage {
  id: string
  number: number
  kind: MessageKind
  from: string
  to: string
  text: string
  operation?: string
  /** "Customer to Shop". */
  ends: string
  /** The operand it is in: "alt [paid]". */
  within?: string
  /** On a communication diagram (J112): its number by nesting, "1.1", said instead of its row. */
  label?: string
  /** When it is sent, on a timing diagram (J115). */
  at?: number
}

export interface ShownFragment {
  id: string
  /** "alt", "ref Pay". */
  name: string
  operator: InteractionOperator
  guards: (string | undefined)[]
  /** A `ref`'s interaction, by its id (J116): it opens onto that interaction's sequence diagram. */
  interaction?: string
  /** A `ref` that names no interaction: why (#45), "Names no interaction: no interaction is called "Bonus"". */
  unnamed?: string
  /** A ref's gates (#45): each with the message through it, "pay (in from Shop)". */
  gates?: string
}

const props = defineProps<{
  lifelines: { id: string; name: string }[]
  messages: ShownMessage[]
  fragments: ShownFragment[]
  /** The operations of each lifeline's class, by its id: what a message to it can call. */
  operations: Record<string, string[]>
  /** How the open view draws the interaction: a sequence diagram (J107), a communication diagram (J112), a timing diagram (J115). */
  drawing?: InteractionNotation
  /** Looked at, not changed (J66). */
  locked?: boolean
  /** The other interactions of the workspace, by the names of their sequence diagrams: what a `ref` can name (J116). */
  interactions?: readonly { id: string; name: string }[]
}>()
const emit = defineEmits<{
  add: [message: { kind: MessageKind; from: string; to: string; text: string; operation?: string; at?: number }]
  edit: [id: string, changes: { kind: MessageKind; from: string; to: string; text: string; operation: string; at?: number }]
  move: [id: string, position: number]
  remove: [id: string]
  addFragment: [operator: InteractionOperator, operands: { guard?: string; messages: string[] }[], text?: string, interaction?: string]
  /** A `ref`'s interaction opened (J116), by its id and the fragment's text. */
  openInteraction: [interaction: string, name: string]
  editFragment: [id: string, guards: string[]]
  removeFragment: [id: string]
  /** Draw the interaction again in another notation (a communication diagram, J112; a timing diagram, J115), a view of this name. */
  drawAgain: [notation: InteractionNotation, name: string]
}>()

const OPERATOR_HELP: Record<InteractionOperator, string> = {
  alt: 'alt: one of its operands happens, the one whose guard holds',
  opt: 'opt: happens only when its guard holds',
  loop: 'loop: happens again while its guard holds',
  par: 'par: its operands happen at the same time',
  break: 'break: happens instead of the rest, when its guard holds',
  critical: 'critical: happens without anything in between',
  ref: 'ref: another interaction happens here',
}

// Adding a message: from, to, of which kind, saying what.
const from = ref('')
const to = ref('')
const kind = ref<MessageKind>('sync')
const text = ref('')
const operation = ref('')
/** On a timing diagram (J115): when it is sent; empty, at its row. */
const at = ref<number | ''>('')
const timed = computed(() => props.drawing === 'umlTiming')
/** A time as a field gives it: a number, 0 or more, else none. */
const time = (value: number | string | undefined) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
const textField = ref<InstanceType<typeof Input>>()
watch(
  () => props.lifelines.map((l) => l.id).join(' '),
  () => {
    const ids = props.lifelines.map((l) => l.id)
    if (!ids.includes(from.value)) from.value = ids[0] ?? ''
    if (!ids.includes(to.value)) to.value = ids[1] ?? ids[0] ?? ''
  },
  { immediate: true },
)
watch(to, () => (operation.value = ''))

function add() {
  if (from.value === '' || to.value === '' || text.value.trim() === '') return
  const sent = timed.value ? time(at.value) : undefined
  emit('add', { kind: kind.value, from: from.value, to: to.value, text: text.value, ...(operation.value && { operation: operation.value }), ...(sent !== undefined && { at: sent }) })
  text.value = ''
  operation.value = ''
}

/** A line drawn on the canvas from lifeline to lifeline: the next message goes between them. */
async function pick(source: string, target: string) {
  folded.value = false
  from.value = source
  to.value = target
  await nextTick()
  ;(textField.value?.$el as HTMLInputElement | undefined)?.focus()
}
defineExpose({ pick })

/** An operation picked fills an empty text, as UML writes a call. */
function callOperation() {
  if (operation.value && text.value.trim() === '') text.value = `${operation.value}()`
}

// Changing a message, in its place in the list.
const editing = ref<string>()
const edited = ref({ kind: 'sync' as MessageKind, from: '', to: '', text: '', operation: '', at: '' as number | '' })
function startEditing(message: ShownMessage) {
  editing.value = message.id
  edited.value = { kind: message.kind, from: message.from, to: message.to, text: message.text, operation: message.operation ?? '', at: message.at ?? '' }
}
function saveEditing() {
  if (editing.value === undefined || edited.value.text.trim() === '') return
  const { at: sent, ...changes } = edited.value
  emit('edit', editing.value, { ...changes, ...(time(sent) !== undefined && { at: time(sent) }) })
  editing.value = undefined
}

// Putting a fragment around messages: its operator, and each operand's guard and messages.
const operator = ref<InteractionOperator>('alt')
const operands = ref<{ guard: string; messages: string[] }[]>([{ guard: '', messages: [] }])
const refersTo = ref('')
/** The interaction a `ref` names (J116), by its id; `''` for a name only. Picked, its name is what the ref says. */
const refersToId = ref('')
watch(refersToId, (id) => {
  const picked = props.interactions?.find((choice) => choice.id === id)
  if (picked) refersTo.value = picked.name
})
const isRef = computed(() => operator.value === 'ref')
/** A message goes into one operand only: ticked in one, it is no longer offered in the others. */
const takenElsewhere = (at: number, id: string) => operands.value.some((operand, i) => i !== at && operand.messages.includes(id))
const canAddFragment = computed(() => (isRef.value ? refersTo.value.trim() !== '' : operands.value.some((operand) => operand.messages.length > 0)))
function addFragment() {
  if (!canAddFragment.value) return
  if (isRef.value) emit('addFragment', 'ref', [], refersTo.value, refersToId.value || undefined)
  else emit('addFragment', operator.value, operands.value.map((operand) => ({ ...(operand.guard.trim() && { guard: operand.guard }), messages: [...operand.messages] })))
  operands.value = [{ guard: '', messages: [] }]
  refersTo.value = ''
  refersToId.value = ''
}

// Changing a fragment's guards.
const editingFragment = ref<string>()
const guards = ref<string[]>([])
function startEditingFragment(fragment: ShownFragment) {
  editingFragment.value = fragment.id
  guards.value = fragment.guards.map((guard) => guard ?? '')
}
function saveFragment() {
  if (editingFragment.value === undefined) return
  emit('editFragment', editingFragment.value, [...guards.value])
  editingFragment.value = undefined
}

// Drawing the interaction again in another notation: a view of its own, by a name; each drawing
// but the open one and the sequence diagram it starts from (J112, J115).
const drawings = computed(() => INTERACTION_NOTATIONS.filter((notation) => notation !== 'umlSequence' && notation !== (props.drawing ?? 'umlSequence')))
const DRAWING_ICON = { umlSequence: NetworkIcon, umlCommunication: NetworkIcon, umlTiming: ActivityIcon } as const
const DRAWING_HELP: Record<InteractionNotation, string> = {
  umlSequence: 'Draw this interaction again with its lifelines side by side, in a view of its own',
  umlCommunication: 'Draw this interaction again as boxes and numbered links, in a view of its own',
  umlTiming: 'Draw this interaction again as bands along a time axis, in a view of its own',
}
const drawingAs = ref<InteractionNotation>()
const drawingName = ref('')
function drawAgain() {
  if (drawingAs.value === undefined || drawingName.value.trim() === '') return
  emit('drawAgain', drawingAs.value, drawingName.value)
  drawingAs.value = undefined
  drawingName.value = ''
}
/** What the list is called: "Sequence", "Communication", "Timing". */
const PANEL: Record<InteractionNotation, string> = { umlSequence: 'Sequence', umlCommunication: 'Communication', umlTiming: 'Timing' }

/** Folded, the list leaves the canvas to the diagram (on a phone above all). */
const folded = ref(false)
const nameOf = (id: string) => props.lifelines.find((l) => l.id === id)?.name ?? id
</script>

<template>
  <aside :aria-label="PANEL[drawing ?? 'umlSequence']" class="bg-popover/90 flex w-80 flex-col gap-2 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur">
    <h3 class="font-semibold">
      <button
        type="button"
        class="hover:bg-accent -mx-1 flex items-center gap-1.5 rounded-md px-1"
        :aria-expanded="!folded"
        aria-controls="interaction-body"
        :title="folded ? 'Show the messages' : 'Fold the messages away'"
        @click="folded = !folded"
      >
        Messages
        <ChevronUpIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': folded }" aria-hidden="true" />
      </button>
    </h3>

    <div v-show="!folded" id="interaction-body" class="flex flex-col gap-2">
      <!-- What a drawing adds of its own: a timing diagram's state changes and constraints (J115). -->
      <slot />
      <p v-if="lifelines.length === 0" class="text-muted-foreground">No lifelines yet. Add a box to this diagram: each box is a lifeline.</p>
      <p v-else-if="messages.length === 0" class="text-muted-foreground">No messages yet. Add one below, or draw from lifeline to lifeline.</p>
      <ol v-else aria-label="Messages" class="-mx-1 flex max-h-60 shrink-0 flex-col gap-0.5 overflow-y-auto">
        <li v-for="(message, i) in messages" :key="message.id" class="rounded-md px-1 py-1">
          <form
            v-if="editing === message.id && !locked"
            :aria-label="`Edit message ${message.number}`"
            class="flex flex-col gap-1.5"
            @submit.prevent="saveEditing"
            @keydown.esc="editing = undefined"
          >
            <div class="grid grid-cols-2 gap-1.5">
              <select v-model="edited.from" aria-label="From" class="form-select h-8">
                <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
              </select>
              <select v-model="edited.to" aria-label="To" class="form-select h-8">
                <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
              </select>
            </div>
            <select v-model="edited.kind" aria-label="Kind" class="form-select h-8">
              <option v-for="k in MESSAGE_KINDS" :key="k" :value="k">{{ MESSAGE_KIND_LABEL[k] }}</option>
            </select>
            <select v-if="operations[edited.to]?.length" v-model="edited.operation" aria-label="Operation" class="form-select h-8">
              <option value="">No operation</option>
              <option v-for="op in operations[edited.to]" :key="op" :value="op">{{ op }}</option>
            </select>
            <Input v-model="edited.text" v-focus aria-label="Message text" autocomplete="off" class="h-8" />
            <Input v-if="timed" v-model.number="edited.at" type="number" min="0" step="any" aria-label="At" placeholder="At its row" class="h-8" />
            <div class="flex gap-1.5">
              <Button type="submit" size="sm" :disabled="edited.text.trim() === ''">Save message</Button>
              <Button type="button" size="sm" variant="ghost" @click="editing = undefined">Cancel</Button>
            </div>
          </form>
          <div v-else class="flex items-start gap-1.5">
            <div class="min-w-0 flex-1">
              <p class="break-words">
                <span class="font-medium tabular-nums">{{ message.label ?? `${message.number}.` }}</span>
                {{ message.text }}
              </p>
              <p class="text-muted-foreground text-xs">
                {{ message.ends }} · {{ MESSAGE_KIND_LABEL[message.kind] }}<template v-if="message.within"> · {{ message.within }}</template><template v-if="timed && message.at !== undefined"> · at {{ message.at }}</template>
              </p>
            </div>
            <div v-if="!locked" class="flex shrink-0 items-center">
              <Button variant="ghost" size="icon-sm" :aria-label="`Edit message ${message.number}`" title="Change the message" @click="startEditing(message)">
                <PencilIcon aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Move message ${message.number} up`" title="Earlier" :disabled="i === 0" @click="emit('move', message.id, i - 1)">
                <ArrowUpIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                :aria-label="`Move message ${message.number} down`"
                title="Later"
                :disabled="i === messages.length - 1"
                @click="emit('move', message.id, i + 1)"
              >
                <ArrowDownIcon aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Delete message ${message.number}`" title="Delete the message" @click="emit('remove', message.id)">
                <Trash2Icon aria-hidden="true" />
              </Button>
            </div>
          </div>
        </li>
      </ol>

      <form v-if="!locked && lifelines.length > 0" aria-label="Add message" class="flex flex-col gap-1.5 border-t pt-2" @submit.prevent="add">
        <div class="grid grid-cols-2 gap-1.5">
          <select v-model="from" aria-label="From" class="form-select h-8" title="The lifeline it goes from">
            <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
          <select v-model="to" aria-label="To" class="form-select h-8" title="The lifeline it goes to">
            <option v-for="l in lifelines" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
        </div>
        <select v-model="kind" aria-label="Kind" class="form-select h-8">
          <option v-for="k in MESSAGE_KINDS" :key="k" :value="k">{{ MESSAGE_KIND_LABEL[k] }}</option>
        </select>
        <select
          v-if="operations[to]?.length"
          v-model="operation"
          aria-label="Operation"
          class="form-select h-8"
          :title="`An operation of ${nameOf(to)} it calls`"
          @change="callOperation"
        >
          <option value="">No operation</option>
          <option v-for="op in operations[to]" :key="op" :value="op">{{ op }}</option>
        </select>
        <Input ref="textField" v-model="text" aria-label="Message text" placeholder="What it says: placeOrder()" autocomplete="off" class="h-8" />
        <Input v-if="timed" v-model.number="at" type="number" min="0" step="any" aria-label="At" placeholder="At: when it is sent (else at its row)" class="h-8" />
        <Button type="submit" size="sm" :disabled="from === '' || to === '' || text.trim() === ''">Add message</Button>
      </form>

      <template v-if="fragments.length > 0">
        <h4 class="text-muted-foreground border-t pt-2 text-xs font-medium">Fragments</h4>
        <ul aria-label="Fragments" class="-mx-1 flex flex-col gap-0.5">
          <li v-for="fragment in fragments" :key="fragment.id" class="rounded-md px-1 py-1">
            <form
              v-if="editingFragment === fragment.id && !locked"
              :aria-label="`Edit fragment ${fragment.name}`"
              class="flex flex-col gap-1.5"
              @submit.prevent="saveFragment"
              @keydown.esc="editingFragment = undefined"
            >
              <Input v-for="(_, at) in guards" :key="at" v-model="guards[at]" :aria-label="`Guard ${at + 1}`" placeholder="Guard" autocomplete="off" class="h-8" />
              <div class="flex gap-1.5">
                <Button type="submit" size="sm">Save fragment</Button>
                <Button type="button" size="sm" variant="ghost" @click="editingFragment = undefined">Cancel</Button>
              </div>
            </form>
            <div v-else class="flex items-start gap-1.5">
              <p class="min-w-0 flex-1 break-words">
                <span class="font-mono font-medium">{{ fragment.name }}</span>
                <span class="text-muted-foreground"> {{ fragment.guards.map((g) => (g ? `[${g}]` : '[ ]')).join(' ') }}</span>
                <!-- A ref that names no interaction (#45) says why: it opens nothing, and OCL does not walk into it. -->
                <span v-if="fragment.unnamed" class="text-muted-foreground block text-xs">{{ fragment.unnamed }}</span>
                <!-- A ref's gates (#45): the messages into and out of it, bound to those inside by name. -->
                <span v-if="fragment.gates" class="text-muted-foreground block text-xs">{{ fragment.gates }}</span>
              </p>
              <!-- A ref that names an interaction (J116) opens onto its sequence diagram, locked too. -->
              <Button
                v-if="fragment.interaction"
                variant="ghost"
                size="icon-sm"
                class="shrink-0"
                :aria-label="`Open fragment ${fragment.name}`"
                title="Open the sequence diagram of the interaction it refers to"
                @click="emit('openInteraction', fragment.interaction, fragment.name.replace(/^ref /, ''))"
              >
                <ZoomInIcon aria-hidden="true" />
              </Button>
              <div v-if="!locked" class="flex shrink-0 items-center">
                <Button
                  v-if="fragment.operator !== 'ref'"
                  variant="ghost"
                  size="icon-sm"
                  :aria-label="`Edit fragment ${fragment.name}`"
                  title="Change its guards"
                  @click="startEditingFragment(fragment)"
                >
                  <PencilIcon aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  :aria-label="`Delete fragment ${fragment.name}`"
                  title="Delete the fragment: its messages stay"
                  @click="emit('removeFragment', fragment.id)"
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              </div>
            </div>
          </li>
        </ul>
      </template>

      <form v-if="!locked && messages.length > 0" aria-label="Add fragment" class="flex flex-col gap-1.5 border-t pt-2" @submit.prevent="addFragment">
        <select v-model="operator" aria-label="Operator" class="form-select h-8" :title="OPERATOR_HELP[operator]">
          <option v-for="op in INTERACTION_OPERATORS" :key="op" :value="op">{{ op }}</option>
        </select>
        <p class="text-muted-foreground text-xs">{{ OPERATOR_HELP[operator] }}</p>
        <template v-if="isRef">
          <!-- The interaction it refers to, by its id (J116): it then opens onto its sequence diagram. -->
          <select v-model="refersToId" aria-label="Interaction" class="form-select h-8">
            <option value="">A name only</option>
            <option v-for="choice in interactions ?? []" :key="choice.id" :value="choice.id">{{ choice.name }}</option>
          </select>
          <Input v-model="refersTo" aria-label="Refers to" placeholder="The interaction it refers to" autocomplete="off" class="h-8" />
        </template>
        <template v-else>
          <div v-for="(operand, at) in operands" :key="at" class="flex flex-col gap-1 rounded-md border p-1.5">
            <Input v-model="operand.guard" :aria-label="`Guard ${at + 1}`" placeholder="Guard: paid" autocomplete="off" class="h-8" />
            <fieldset :aria-label="`Messages of operand ${at + 1}`" class="flex max-h-28 flex-col gap-0.5 overflow-y-auto">
              <label
                v-for="message in messages"
                :key="message.id"
                class="flex items-center gap-2 text-xs"
                :class="{ 'opacity-50': takenElsewhere(at, message.id) }"
              >
                <input v-model="operand.messages" type="checkbox" class="accent-primary size-3.5" :value="message.id" :disabled="takenElsewhere(at, message.id)" />
                {{ message.label ?? `${message.number}.` }} {{ message.text }}
              </label>
            </fieldset>
          </div>
          <Button v-if="operator !== 'opt' && operator !== 'loop' && operator !== 'break'" type="button" size="sm" variant="ghost" @click="operands.push({ guard: '', messages: [] })">
            <PlusIcon aria-hidden="true" />
            Add operand
          </Button>
        </template>
        <Button type="submit" size="sm" :disabled="!canAddFragment">Add fragment</Button>
      </form>

      <!-- The same interaction drawn again: as boxes and numbered links (J112), as bands along a time axis (J115). -->
      <div v-if="!locked" class="flex flex-col gap-1.5 border-t pt-2">
        <template v-for="notation in drawings" :key="notation">
          <form
            v-if="drawingAs === notation"
            :aria-label="`New ${INTERACTION_DIAGRAM[notation]}`"
            class="flex flex-col gap-1.5"
            @submit.prevent="drawAgain"
            @keydown.esc="drawingAs = undefined"
          >
            <Input v-model="drawingName" v-focus aria-label="Title" placeholder="Checkout links, …" autocomplete="off" class="h-8" />
            <div class="flex gap-1.5">
              <Button type="submit" size="sm" :disabled="drawingName.trim() === ''">Add {{ INTERACTION_DIAGRAM[notation] }}</Button>
              <Button type="button" size="sm" variant="ghost" @click="drawingAs = undefined">Cancel</Button>
            </div>
          </form>
          <Button v-else type="button" size="sm" variant="outline" :title="DRAWING_HELP[notation]" @click="(drawingAs = notation), (drawingName = '')">
            <component :is="DRAWING_ICON[notation]" aria-hidden="true" />
            New {{ INTERACTION_DIAGRAM[notation] }}
          </Button>
        </template>
      </div>
    </div>
  </aside>
</template>
