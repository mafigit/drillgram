<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ActivityIcon, ChartNoAxesGanttIcon, LocateFixedIcon, NetworkIcon, PlusIcon, Trash2Icon, WorkflowIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// The views of the box that is open (of the Overview, on the Overview): one tab each, the first
// view first. A box can have several views, each with its own cards and layout: its structure,
// how it is deployed, a flow through it. "+" adds one; a view that was added is renamed with a
// double-click on its tab and deleted with the button in it, at once: undo brings it back. A flow (J13) is such a view that
// tells numbered steps: its tab has its sign, and "New flow" adds one. A UML sequence diagram
// (J107) is one whose cards are lifelines with messages between them, its tab with its sign
// ("New sequence diagram" stands with the controls of the view: NewSequenceDiagram.vue). A
// communication diagram (J112) shows the interaction of one as boxes and numbered links, a timing
// diagram (J115) as bands along a time axis.
const props = defineProps<{
  /** `context`: a System Context view (J95), named after its box: it keeps its name. */
  views: { id: string; name: string; to: string; flow?: boolean; context?: boolean; interaction?: boolean; communication?: boolean; timing?: boolean }[]
  current: string
  /** Looked at, not changed (J66): the tabs only go from view to view. */
  locked?: boolean
}>()
const emit = defineEmits<{
  add: [name: string, copy: boolean]
  addFlow: [name: string]
  rename: [viewId: string, name: string]
  remove: [viewId: string]
}>()

/** The first view is the one every box has: it keeps its name and cannot be deleted. */
const isAdded = (viewId: string) => props.views[0]?.id !== viewId
const changeable = (viewId: string) => !props.locked && isAdded(viewId)

// Adding: a name, and whether the new view starts with what this one shows.
const adding = ref(false)
const newName = ref('')
const copy = ref(true)

function add() {
  if (newName.value.trim() === '') return
  emit('add', newName.value, copy.value)
  adding.value = false
  newName.value = ''
  copy.value = true
}

// A flow: a name; it starts empty, its steps bring their cards.
const addingFlow = ref(false)
const flowName = ref('')

function addFlow() {
  if (flowName.value.trim() === '') return
  emit('addFlow', flowName.value)
  addingFlow.value = false
  flowName.value = ''
}

// Deleting: at once, and a note says that undo brings the view back. No question first: a
// popover that asked took the editor's keys meanwhile (Cmd+Z undid the step behind it).
const deleted = ref<string>()
let noteGoes: ReturnType<typeof setTimeout> | undefined
function remove(view: { id: string; name: string }) {
  emit('remove', view.id)
  deleted.value = view.name
  clearTimeout(noteGoes)
  noteGoes = setTimeout(() => (deleted.value = undefined), 6000)
}
onBeforeUnmount(() => clearTimeout(noteGoes))

// Renaming: in the tab itself. Enter or leaving the field saves, Escape does not.
const renaming = ref<string>()
const renamed = ref('')
const field = ref<HTMLInputElement[]>()

const renamable = (view: { id: string; context?: boolean }) => changeable(view.id) && !view.context

async function startRenaming(view: { id: string; name: string; context?: boolean }) {
  if (!renamable(view)) return
  renaming.value = view.id
  renamed.value = view.name
  await nextTick()
  field.value?.[0]?.select()
}

function commitRenaming() {
  const viewId = renaming.value
  renaming.value = undefined
  if (viewId !== undefined && renamed.value.trim() !== '') emit('rename', viewId, renamed.value)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1" data-tour="views">
    <!-- Nothing here changes its width with the view that is open: every added tab has its own
         delete button, so going from tab to tab moves no tab and no button. It shows on the open
         tab, a pointed-at one and where nothing hovers; elsewhere it keeps its room unseen. -->
    <div role="tablist" aria-label="Views" class="bg-muted/70 flex items-center gap-0.5 rounded-lg p-0.5">
      <div
        v-for="view in views"
        :key="view.id"
        role="presentation"
        class="group/tab flex h-7 items-center rounded-md transition-colors"
        :class="view.id === current ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
      >
        <input
          v-if="renaming === view.id"
          ref="field"
          v-model="renamed"
          aria-label="View title"
          autocomplete="off"
          class="bg-background text-foreground h-7 w-32 rounded-md border px-2 text-sm outline-none"
          @keydown.enter="commitRenaming"
          @keydown.esc="renaming = undefined"
          @blur="commitRenaming"
        />
        <template v-else>
          <RouterLink
            role="tab"
            :to="view.to"
            :aria-selected="view.id === current"
            :data-interaction="view.interaction ? 'true' : undefined"
            :data-communication="view.communication ? 'true' : undefined"
            :data-timing="view.timing ? 'true' : undefined"
            :title="renamable(view) ? 'Double-click to rename' : undefined"
            class="text-sm leading-7 font-medium whitespace-nowrap"
            :class="changeable(view.id) ? 'pr-1 pl-2.5' : 'px-2.5'"
            @dblclick.prevent="startRenaming(view)"
          >
            <WorkflowIcon v-if="view.flow" class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" /><ChartNoAxesGanttIcon
              v-else-if="view.interaction"
              class="mr-1 inline size-3.5 align-[-2px]"
              aria-hidden="true"
            /><NetworkIcon
              v-else-if="view.communication"
              class="mr-1 inline size-3.5 align-[-2px]"
              aria-hidden="true"
            /><ActivityIcon
              v-else-if="view.timing"
              class="mr-1 inline size-3.5 align-[-2px]"
              aria-hidden="true"
            /><LocateFixedIcon
              v-else-if="view.context"
              class="mr-1 inline size-3.5 align-[-2px]"
              aria-hidden="true"
            />{{ view.name }}
          </RouterLink>
          <button
            v-if="changeable(view.id)"
            type="button"
            class="hover:bg-muted hover:text-destructive text-muted-foreground mr-0.5 grid size-6 place-items-center rounded transition-opacity focus-visible:opacity-100 group-hover/tab:opacity-100 [@media(hover:none)]:opacity-100"
            :class="view.id === current ? 'opacity-100' : 'opacity-0'"
            :aria-label="`Delete the view ${view.name}`"
            title="Delete this view (undo brings it back)"
            @click="remove(view)"
          >
            <Trash2Icon class="size-3.5" aria-hidden="true" />
          </button>
        </template>
      </div>
    </div>
    <Popover v-if="!locked" v-model:open="adding">
      <PopoverTrigger as-child>
        <Button variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="New view" title="New view">
          <PlusIcon aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" class="w-64">
        <form aria-label="New view" class="flex flex-col gap-2.5" @submit.prevent="add">
          <Input v-model="newName" v-focus aria-label="Title" placeholder="Deployment, Data flow, …" autocomplete="off" class="h-9" />
          <label class="text-muted-foreground flex items-center gap-2 text-xs">
            <input v-model="copy" type="checkbox" class="accent-primary size-3.5" />
            Start with the cards of this view
          </label>
          <Button type="submit" size="sm" :disabled="newName.trim() === ''">Add view</Button>
        </form>
      </PopoverContent>
    </Popover>
    <Popover v-if="!locked" v-model:open="addingFlow">
      <PopoverTrigger as-child>
        <Button variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="New flow" title="New flow: numbered steps along the connections (C4's dynamic diagram)">
          <WorkflowIcon aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" class="w-64">
        <form aria-label="New flow" class="flex flex-col gap-2.5" @submit.prevent="addFlow">
          <Input v-model="flowName" v-focus aria-label="Title" placeholder="Place an order, Sign in, …" autocomplete="off" class="h-9" />
          <p class="text-muted-foreground text-xs">A view of its own: each step goes along a connection, numbered in order.</p>
          <Button type="submit" size="sm" :disabled="flowName.trim() === ''">Add flow</Button>
        </form>
      </PopoverContent>
    </Popover>
    <p role="status" class="text-muted-foreground text-xs" :class="{ 'sr-only': !deleted }">
      <template v-if="deleted">Deleted the view "{{ deleted }}". Undo brings it back.</template>
    </p>
  </div>
</template>
