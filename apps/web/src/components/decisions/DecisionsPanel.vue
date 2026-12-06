<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeftIcon, FileDownIcon, PencilIcon, PlusIcon, ScrollTextIcon, Trash2Icon, XIcon } from '@lucide/vue'
import { DECISION_STATUSES, DECISION_STATUS_LABEL, adrName, nextDecisionNumber, statusText, supersededBy } from '@drillgram/model'
import type { Decision, DecisionStatus, Workspace, WorkspaceEvent } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import MarkdownField from '../MarkdownField.vue'
import { renderMarkdown } from '@/lib/markdown'

// The architecture decisions of the workspace (J101): diagrams show the outcome of decisions, the
// why lives here, in Nygard's format. The list (number, title, status; filtered by status or by the
// box whose badge was pressed), one decision opened (its sections as Markdown, the boxes it is
// about, each opening where it stands), and the form that writes one. Locked, and in the viewer,
// everything reads and opens, nothing changes.

const props = defineProps<{
  workspace: Workspace
  /** Looked at, not changed (J66, J80). */
  locked: boolean
  /** The cards selected on the canvas: a new decision is about them. */
  selected: readonly string[]
  /** A box and a connection in words. */
  boxName: (id: string) => string
  connectionName: (id: string) => string
  /** Today, as a day: a new decision is dated so. */
  today: () => string
}>()
/** The box whose decisions alone are listed (its badge was pressed); none: all of them. */
const about = defineModel<string | undefined>('about')
const emit = defineEmits<{
  dispatch: [event: WorkspaceEvent]
  /** Open where a box stands, with it selected. */
  go: [box: string]
  export: []
  close: []
}>()

const decisions = computed(() => props.workspace.decisions ?? [])
const filter = ref<DecisionStatus | ''>('')
const shown = computed(() =>
  decisions.value.filter((d) => (filter.value === '' || d.status === filter.value) && (about.value === undefined || d.boxes?.includes(about.value))),
)

/** The decision open, by its number; none: the list. */
const opened = ref<number>()
const decision = computed(() => decisions.value.find((d) => d.number === opened.value))
/** The form: a new decision, or the one open. */
const editing = ref<'new' | 'open'>()
watch(about, () => {
  opened.value = undefined
  editing.value = undefined
})
// A decision that is gone (deleted, undone) leaves the list behind.
watch(decision, (now) => {
  if (now === undefined && opened.value !== undefined) opened.value = undefined
})
watch(
  () => props.locked,
  (locked) => locked && (editing.value = undefined),
)

const counted = (n: number) => `${n} ${n === 1 ? 'decision' : 'decisions'}`

// The form.
const title = ref('')
const date = ref('')
const context = ref('')
const said = ref('')
const consequences = ref('')
/** What a new decision is about: the selected cards, or the box of the badge. */
const newAbout = ref<string[]>([])

/** The form of a new decision; `given`: about these boxes (a card's "Record decision"). */
function startNew(given?: readonly string[]) {
  ;[title.value, date.value, context.value, said.value, consequences.value] = ['', props.today(), '', '', '']
  const boxes = (given ?? props.selected).filter((id) => props.workspace.model.objects.some((o) => o.id === id))
  newAbout.value = boxes.length > 0 ? [...boxes] : about.value === undefined ? [] : [about.value]
  editing.value = 'new'
}
defineExpose({ startNew })
function startEdit(d: Decision) {
  ;[title.value, date.value, context.value, said.value, consequences.value] = [d.title, d.date, d.context ?? '', d.decision ?? '', d.consequences ?? '']
  editing.value = 'open'
}
function save() {
  if (title.value.trim() === '') return
  const text = { title: title.value, date: date.value || props.today(), context: context.value, decision: said.value, consequences: consequences.value }
  if (editing.value === 'new') {
    const next = nextDecisionNumber(props.workspace)
    emit('dispatch', { type: 'decisionAdded', ...text, ...(newAbout.value.length > 0 && { boxes: newAbout.value }) })
    opened.value = next
  } else if (decision.value) {
    emit('dispatch', { type: 'decisionEdited', number: decision.value.number, ...text })
  }
  editing.value = undefined
}

// The decision open: its status, what it is about.
const supersedes = computed(() => (decision.value ? supersededBy(props.workspace, decision.value.number) : []))
const others = computed(() => decisions.value.filter((d) => d.number !== opened.value))
/** "Superseded" was picked, waiting for the decision that supersedes it. */
const superseding = ref(false)
watch(opened, () => (superseding.value = false))
const statusShown = computed(() => (superseding.value ? 'superseded' : (decision.value?.status ?? 'proposed')))
function setStatus(status: string) {
  const d = decision.value
  if (!d || !(DECISION_STATUSES as readonly string[]).includes(status)) return
  if (status === 'superseded') {
    // Superseded is by another one: picked next.
    superseding.value = d.status !== 'superseded'
    return
  }
  superseding.value = false
  emit('dispatch', { type: 'decisionStatusSet', number: d.number, status: status as DecisionStatus })
}
function supersede(by: string) {
  const d = decision.value
  if (!d || by === '') return
  superseding.value = false
  emit('dispatch', { type: 'decisionStatusSet', number: d.number, status: 'superseded', by: Number(by) })
}

const linkable = computed(() => {
  const d = decision.value
  if (!d) return { boxes: [], connections: [] }
  return {
    boxes: props.workspace.model.objects.filter((o) => !d.boxes?.includes(o.id)).map((o) => ({ id: o.id, name: o.name })),
    connections: props.workspace.model.connections.filter((c) => !d.connections?.includes(c.id)).map((c) => ({ id: c.id, name: props.connectionName(c.id) })),
  }
})
function link(value: string, select: HTMLSelectElement) {
  const d = decision.value
  select.value = ''
  if (!d || value === '') return
  const [what, id] = [value.slice(0, 1), value.slice(2)]
  emit('dispatch', { type: 'decisionLinked', number: d.number, ...(what === 'b' ? { boxes: [id] } : { connections: [id] }) })
}
function unlink(what: 'boxes' | 'connections', id: string) {
  if (decision.value) emit('dispatch', { type: 'decisionUnlinked', number: decision.value.number, [what]: [id] })
}
function remove() {
  if (!decision.value) return
  emit('dispatch', { type: 'decisionRemoved', number: decision.value.number })
  opened.value = undefined
}

const sections = computed(() => {
  const d = decision.value
  return d ? ([['Context', d.context], ['Decision', d.decision], ['Consequences', d.consequences]] as const) : []
})
const STATUS_CLASS: Record<DecisionStatus, string> = {
  proposed: 'decision-status is-proposed',
  accepted: 'decision-status is-accepted',
  deprecated: 'decision-status is-deprecated',
  superseded: 'decision-status is-superseded',
}
const entry = 'hover:bg-accent flex w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left'
</script>

<template>
  <aside aria-label="Decisions" class="bg-popover/90 flex w-80 flex-col gap-3 rounded-2xl border p-3 text-sm shadow-lg backdrop-blur">
    <div class="flex items-center gap-2">
      <!-- Not a second h2: the title of the diagram is the canvas's one. -->
      <h3 class="min-w-0 flex-1 font-semibold">Decisions</h3>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>

    <!-- The form: a new decision, or the open one changed. -->
    <form v-if="editing" aria-label="Decision" class="flex flex-col gap-2" @submit.prevent="save">
      <label class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs font-medium">Title</span>
        <Input v-model="title" v-focus aria-label="Title" placeholder="Use PostgreSQL for orders" />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs font-medium">Date</span>
        <Input v-model="date" type="date" aria-label="Date" />
      </label>
      <div v-for="[name, text] in ([['Context', context], ['Decision', said], ['Consequences', consequences]] as const)" :key="name" class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs font-medium" aria-hidden="true">{{ name }}</span>
        <MarkdownField
          :model-value="text"
          :label="name"
          class="h-28"
          @update:model-value="(value: string) => (name === 'Context' ? (context = value) : name === 'Decision' ? (said = value) : (consequences = value))"
          @save="save"
          @cancel="editing = undefined"
        />
      </div>
      <p v-if="editing === 'new'" class="text-muted-foreground text-xs">
        {{ newAbout.length > 0 ? `About: ${newAbout.map(boxName).join(', ')}` : 'About no box yet: select cards first, or link boxes afterwards.' }}
      </p>
      <div class="flex justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" @click="editing = undefined">Cancel</Button>
        <Button type="submit" size="sm" :disabled="title.trim() === ''">{{ editing === 'new' ? 'Add' : 'Save' }}</Button>
      </div>
    </form>

    <!-- One decision, opened. -->
    <template v-else-if="decision">
      <Button variant="ghost" size="sm" class="text-muted-foreground -ml-1 self-start" @click="opened = undefined">
        <ArrowLeftIcon aria-hidden="true" />
        All decisions
      </Button>
      <article :aria-label="`${adrName(decision.number)}: ${decision.title}`" class="flex flex-col gap-3">
        <h4 class="font-semibold break-words">{{ adrName(decision.number) }}: {{ decision.title }}</h4>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <template v-if="!locked">
            <select :value="statusShown" aria-label="Status" class="form-select h-8!" @change="setStatus(($event.target as HTMLSelectElement).value)">
              <option v-for="status in DECISION_STATUSES" :key="status" :value="status" :disabled="status === 'superseded' && others.length === 0">
                {{ DECISION_STATUS_LABEL[status] }}
              </option>
            </select>
            <select
              v-if="statusShown === 'superseded'"
              :value="decision.supersededBy ?? ''"
              aria-label="Superseded by"
              class="form-select h-8! max-w-40"
              @change="supersede(($event.target as HTMLSelectElement).value)"
            >
              <option value="" disabled>By…</option>
              <option v-for="other in others" :key="other.number" :value="other.number">{{ adrName(other.number) }}: {{ other.title }}</option>
            </select>
          </template>
          <span v-else-if="decision.supersededBy === undefined" :class="STATUS_CLASS[decision.status]">{{ statusText(decision) }}</span>
          <span class="text-muted-foreground">{{ decision.date }}</span>
        </div>
        <!-- Between decisions: the one that took its place, those it took the place of. -->
        <div v-if="decision.supersededBy !== undefined || supersedes.length > 0" class="flex flex-wrap gap-1">
          <Button v-if="decision.supersededBy !== undefined" variant="outline" size="xs" @click="opened = decision.supersededBy">
            Superseded by {{ adrName(decision.supersededBy) }}
          </Button>
          <Button v-for="number in supersedes" :key="number" variant="outline" size="xs" @click="opened = number">Supersedes {{ adrName(number) }}</Button>
        </div>

        <section v-for="[heading, text] in sections" :key="heading" class="flex flex-col gap-1">
          <h5 class="text-muted-foreground text-xs font-medium">{{ heading }}</h5>
          <!-- Markdown, HTML off: lib/markdown.ts makes it safe. -->
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div v-if="text" class="card-text decision-text text-left" v-html="renderMarkdown(text)" />
          <p v-else class="text-muted-foreground text-xs italic">Not written yet.</p>
        </section>

        <section class="flex flex-col gap-1">
          <h5 class="text-muted-foreground text-xs font-medium">About</h5>
          <ul v-if="decision.boxes?.length || decision.connections?.length" aria-label="About" class="flex flex-col gap-0.5">
            <li v-for="box in decision.boxes ?? []" :key="box" class="flex items-center gap-1">
              <button type="button" :class="entry" class="min-w-0 flex-1" :title="`Open where ${boxName(box)} stands`" @click="emit('go', box)">
                <span class="break-words">{{ boxName(box) }}</span>
              </button>
              <Button v-if="!locked" variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Unlink ${boxName(box)}`" title="Not about this box" @click="unlink('boxes', box)">
                <XIcon aria-hidden="true" />
              </Button>
            </li>
            <li v-for="line in decision.connections ?? []" :key="line" class="flex items-center gap-1">
              <span class="min-w-0 flex-1 px-1.5 py-1 break-words">{{ connectionName(line) }}</span>
              <Button v-if="!locked" variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="`Unlink ${connectionName(line)}`" title="Not about this connection" @click="unlink('connections', line)">
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          </ul>
          <p v-else class="text-muted-foreground px-1.5 text-xs">About no box yet.</p>
          <select
            v-if="!locked && (linkable.boxes.length > 0 || linkable.connections.length > 0)"
            aria-label="Link a box"
            class="form-select h-8! text-xs!"
            @change="link(($event.target as HTMLSelectElement).value, $event.target as HTMLSelectElement)"
          >
            <option value="">Link a box or connection…</option>
            <optgroup v-if="linkable.boxes.length > 0" label="Boxes">
              <option v-for="box in linkable.boxes" :key="box.id" :value="`b:${box.id}`">{{ box.name }}</option>
            </optgroup>
            <optgroup v-if="linkable.connections.length > 0" label="Connections">
              <option v-for="line in linkable.connections" :key="line.id" :value="`c:${line.id}`">{{ line.name }}</option>
            </optgroup>
          </select>
        </section>

        <div v-if="!locked" class="flex justify-end gap-1.5">
          <Button variant="ghost" size="sm" class="text-muted-foreground" @click="remove">
            <Trash2Icon aria-hidden="true" />
            Delete
          </Button>
          <Button variant="outline" size="sm" @click="startEdit(decision)">
            <PencilIcon aria-hidden="true" />
            Edit
          </Button>
        </div>
      </article>
    </template>

    <!-- The list. -->
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="filter" aria-label="Filter by status" class="form-select h-8! flex-1 text-xs!">
          <option value="">Every status</option>
          <option v-for="status in DECISION_STATUSES" :key="status" :value="status">{{ DECISION_STATUS_LABEL[status] }}</option>
        </select>
        <span v-if="about !== undefined" class="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-0.5 pl-2 text-xs">
          About {{ boxName(about) }}
          <Button variant="ghost" size="icon-xs" class="size-5!" aria-label="All boxes" title="The decisions about every box" @click="about = undefined">
            <XIcon aria-hidden="true" />
          </Button>
        </span>
      </div>
      <ul v-if="shown.length > 0" aria-label="Decision records" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
        <li v-for="d in shown" :key="d.number">
          <button type="button" :class="entry" @click="opened = d.number">
            <ScrollTextIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="text-muted-foreground font-mono text-xs">{{ adrName(d.number) }}</span>
              <span class="block break-words">{{ d.title }}</span>
              <span :class="STATUS_CLASS[d.status]">{{ statusText(d) }}</span>
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="text-muted-foreground">
        {{ decisions.length === 0 ? 'No decisions yet. A decision records why the boxes are as they are.' : `None of the ${counted(decisions.length)} here.` }}
      </p>
      <div class="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" size="sm" :disabled="decisions.length === 0" title="Every decision as one Markdown document of ADRs" @click="emit('export')">
          <FileDownIcon aria-hidden="true" />
          Export as Markdown
        </Button>
        <Button v-if="!locked" variant="outline" size="sm" @click="startNew()">
          <PlusIcon aria-hidden="true" />
          New decision
        </Button>
      </div>
    </template>
  </aside>
</template>
