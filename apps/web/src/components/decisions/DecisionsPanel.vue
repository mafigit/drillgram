<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeftIcon, FileDownIcon, PencilIcon, PlusIcon, ScrollTextIcon, Trash2Icon, XIcon } from '@lucide/vue'
import { DECISION_STATUSES } from '@drillgram/model'
import type { DecisionStatus, Workspace, WorkspaceEvent } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import MarkdownField from '../MarkdownField.vue'
import { renderMarkdown } from '@/lib/markdown'
import { decisionForm, decisionMenu, decisionSaved, decisionsMenu } from '../../session/decisionMenu'
import type { DecisionForm } from '../../session/decisionMenu'

// The architecture decisions of the workspace (J101): diagrams show the outcome of decisions, the
// why lives here, in Nygard's format. The list (number, title, status; filtered by status or by the
// box whose badge was pressed), one decision opened (its sections as Markdown, the boxes it is
// about, each opening where it stands), and the form that writes one. Locked, and in the viewer,
// everything reads and opens, nothing changes. What it offers and says is `session/decisionMenu.ts`'s.

const props = defineProps<{
  workspace: Workspace
  /** The open view: a box that stands on it opens there. */
  view: string
  /** Looked at, not changed (J66, J80). */
  locked: boolean
  /** The cards selected on the canvas: a new decision is about them. */
  selected: readonly string[]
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

const filter = ref<DecisionStatus | ''>('')
const list = computed(() => decisionsMenu(props.workspace, { about: about.value, status: filter.value || undefined, locked: props.locked }))

/** The decision open, by its number; none: the list. */
const opened = ref<number>()
const decision = computed(() => (opened.value === undefined ? undefined : decisionMenu(props.workspace, props.view, opened.value, props.locked)))
/** The form: a new decision, or the one open; what is typed in it. */
const form = ref<DecisionForm>()
const writing = ref<'new' | 'open'>()
watch(about, () => {
  opened.value = undefined
  form.value = undefined
})
// A decision that is gone (deleted, undone) leaves the list behind.
watch(decision, (now) => {
  if (now === undefined && opened.value !== undefined) opened.value = undefined
})
watch(
  () => props.locked,
  (locked) => locked && (form.value = undefined),
)

/** The form of a new decision; `given`: about these boxes (a card's "Record decision"). */
function startNew(given?: readonly string[]) {
  form.value = decisionForm(props.workspace, props.today(), { given, selected: props.selected, about: about.value, locked: props.locked })
  writing.value = 'new'
}
defineExpose({ startNew })
function startEdit() {
  form.value = decisionForm(props.workspace, props.today(), { number: opened.value, locked: props.locked })
  writing.value = 'open'
}
function save() {
  if (!form.value) return
  const saved = decisionSaved(props.workspace, props.today(), form.value.text, writing.value === 'new' ? { boxes: form.value.boxes } : { number: opened.value })
  if (!saved) return
  emit('dispatch', saved.event)
  opened.value = saved.opens
  form.value = undefined
}

// The decision open: its status, what it is about.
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

function link(value: string, select: HTMLSelectElement) {
  const d = decision.value
  select.value = ''
  if (!d || value === '') return
  const [what, id] = [value.slice(0, 1), value.slice(2)]
  emit('dispatch', { type: 'decisionLinked', number: d.number, ...(what === 'b' ? { boxes: [id] } : { connections: [id] }) })
}
function takeOff(what: 'boxes' | 'connections', id: string) {
  if (decision.value) emit('dispatch', { type: 'decisionUnlinked', number: decision.value.number, [what]: [id] })
}
function remove() {
  if (!decision.value) return
  emit('dispatch', { type: 'decisionRemoved', number: decision.value.number })
  opened.value = undefined
}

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
      <h3 class="min-w-0 flex-1 font-semibold">{{ list.title }}</h3>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Close" title="Close" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>

    <!-- The form: a new decision, or the open one changed. -->
    <form v-if="form" aria-label="Decision" class="flex flex-col gap-2" @submit.prevent="save">
      <template v-for="{ field, label, placeholder } in form.fields" :key="field">
        <label v-if="field === 'title' || field === 'date'" class="flex flex-col gap-1">
          <span class="text-muted-foreground text-xs font-medium">{{ label }}</span>
          <Input v-if="field === 'title'" v-model="form.text.title" v-focus :aria-label="label" :placeholder="placeholder" />
          <Input v-else v-model="form.text.date" type="date" :aria-label="label" />
        </label>
        <div v-else class="flex flex-col gap-1">
          <span class="text-muted-foreground text-xs font-medium" aria-hidden="true">{{ label }}</span>
          <MarkdownField v-model="form.text[field]" :label="label" class="h-28" @save="save" @cancel="form = undefined" />
        </div>
      </template>
      <p v-if="form.about" class="text-muted-foreground text-xs">{{ form.about }}</p>
      <div class="flex justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" @click="form = undefined">{{ form.cancel }}</Button>
        <Button type="submit" size="sm" :disabled="form.text.title.trim() === ''">{{ form.save }}</Button>
      </div>
    </form>

    <!-- One decision, opened. -->
    <template v-else-if="decision">
      <Button variant="ghost" size="sm" class="text-muted-foreground -ml-1 self-start" @click="opened = undefined">
        <ArrowLeftIcon aria-hidden="true" />
        {{ decision.words.back }}
      </Button>
      <article :aria-label="decision.says" class="flex flex-col gap-3">
        <h4 class="font-semibold break-words">{{ decision.says }}</h4>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <template v-if="decision.statuses && decision.by">
            <select :value="statusShown" aria-label="Status" class="form-select h-8!" @change="setStatus(($event.target as HTMLSelectElement).value)">
              <option v-for="{ status, says, can } in decision.statuses" :key="status" :value="status" :disabled="!can">{{ says }}</option>
            </select>
            <select
              v-if="statusShown === 'superseded'"
              :value="decision.supersededBy?.number ?? ''"
              :aria-label="decision.by.label"
              class="form-select h-8! max-w-40"
              @change="supersede(($event.target as HTMLSelectElement).value)"
            >
              <option value="" disabled>{{ decision.by.asks }}</option>
              <option v-for="other in decision.by.choices" :key="other.number" :value="other.number">{{ other.says }}</option>
            </select>
          </template>
          <span v-else-if="decision.supersededBy === undefined" :class="STATUS_CLASS[decision.status]">{{ decision.statusSays }}</span>
          <span class="text-muted-foreground">{{ decision.date }}</span>
        </div>
        <!-- Between decisions: the one that took its place, those it took the place of. -->
        <div v-if="decision.supersededBy || decision.supersedes.length > 0" class="flex flex-wrap gap-1">
          <Button v-for="other in [...(decision.supersededBy ? [decision.supersededBy] : []), ...decision.supersedes]" :key="other.says" variant="outline" size="xs" @click="opened = other.number">{{ other.says }}</Button>
        </div>

        <section v-for="{ heading, text, none } in decision.sections" :key="heading" class="flex flex-col gap-1">
          <h5 class="text-muted-foreground text-xs font-medium">{{ heading }}</h5>
          <!-- Markdown, HTML off: lib/markdown.ts makes it safe. -->
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div v-if="text" class="card-text decision-text text-left" v-html="renderMarkdown(text)" />
          <p v-else class="text-muted-foreground text-xs italic">{{ none }}</p>
        </section>

        <section class="flex flex-col gap-1">
          <h5 class="text-muted-foreground text-xs font-medium">{{ decision.words.about }}</h5>
          <p v-if="decision.none" class="text-muted-foreground px-1.5 text-xs">{{ decision.none }}</p>
          <ul v-else :aria-label="decision.words.about" class="flex flex-col gap-0.5">
            <li v-for="{ id, name, says, unlink } in decision.boxes" :key="id" class="flex items-center gap-1">
              <button type="button" :class="entry" class="min-w-0 flex-1" :title="says" @click="emit('go', id)">
                <span class="break-words">{{ name }}</span>
              </button>
              <Button v-if="unlink" variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="unlink.says" :title="unlink.about" @click="takeOff('boxes', id)">
                <XIcon aria-hidden="true" />
              </Button>
            </li>
            <li v-for="{ id, says, unlink } in decision.connections" :key="id" class="flex items-center gap-1">
              <span class="min-w-0 flex-1 px-1.5 py-1 break-words">{{ says }}</span>
              <Button v-if="unlink" variant="ghost" size="icon-xs" class="text-muted-foreground" :aria-label="unlink.says" :title="unlink.about" @click="takeOff('connections', id)">
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          </ul>
          <select
            v-if="decision.link"
            :aria-label="decision.link.label"
            class="form-select h-8! text-xs!"
            @change="link(($event.target as HTMLSelectElement).value, $event.target as HTMLSelectElement)"
          >
            <option value="">{{ decision.link.asks }}</option>
            <optgroup v-if="decision.link.boxes.length > 0" :label="decision.words.boxes">
              <option v-for="box in decision.link.boxes" :key="box.id" :value="`b:${box.id}`">{{ box.name }}</option>
            </optgroup>
            <optgroup v-if="decision.link.connections.length > 0" :label="decision.words.connections">
              <option v-for="line in decision.link.connections" :key="line.id" :value="`c:${line.id}`">{{ line.says }}</option>
            </optgroup>
          </select>
        </section>

        <div v-if="decision.edit && decision.remove" class="flex justify-end gap-1.5">
          <Button variant="ghost" size="sm" class="text-muted-foreground" @click="remove">
            <Trash2Icon aria-hidden="true" />
            {{ decision.remove.says }}
          </Button>
          <Button variant="outline" size="sm" @click="startEdit">
            <PencilIcon aria-hidden="true" />
            {{ decision.edit.says }}
          </Button>
        </div>
      </article>
    </template>

    <!-- The list. -->
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="filter" :aria-label="list.words.filter" class="form-select h-8! flex-1 text-xs!">
          <option v-for="{ status = '', says } in list.filters" :key="status" :value="status">{{ says }}</option>
        </select>
        <span v-if="list.about" class="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-0.5 pl-2 text-xs">
          {{ list.about.says }}
          <Button variant="ghost" size="icon-xs" class="size-5!" :aria-label="list.about.all" :title="list.about.allSays" @click="about = undefined">
            <XIcon aria-hidden="true" />
          </Button>
        </span>
      </div>
      <ul v-if="!list.none" :aria-label="list.words.list" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
        <li v-for="d in list.decisions" :key="d.number">
          <button type="button" :class="entry" @click="opened = d.number">
            <ScrollTextIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="text-muted-foreground font-mono text-xs">{{ d.adr }}</span>
              <span class="block break-words">{{ d.title }}</span>
              <span :class="STATUS_CLASS[d.status]">{{ d.says }}</span>
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="text-muted-foreground">{{ list.none }}</p>
      <div class="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" size="sm" :disabled="!list.export.ready" :title="list.export.about" @click="emit('export')">
          <FileDownIcon aria-hidden="true" />
          {{ list.export.says }}
        </Button>
        <Button v-if="list.add" variant="outline" size="sm" @click="startNew()">
          <PlusIcon aria-hidden="true" />
          {{ list.add.says }}
        </Button>
      </div>
    </template>
  </aside>
</template>
