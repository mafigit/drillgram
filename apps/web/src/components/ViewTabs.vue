<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { ActivityIcon, ChartNoAxesGanttIcon, ChevronLeftIcon, ChevronRightIcon, EllipsisVerticalIcon, LocateFixedIcon, NetworkIcon, PlusIcon, Trash2Icon, WorkflowIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// The views of the box that is open (of the Overview, on the Overview): one tab each, the first
// view first. A box can have several views, each with its own cards and layout: its structure,
// how it is deployed, a flow through it. "+" adds one; a view that was added is renamed with a
// double-click on its tab and deleted with the button in it (on a touch screen, in the tab's
// menu), at once: the editor's change chip says so, with its Undo (#90). A flow (J13) is such a view that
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

// Deleting: at once, and the editor's change chip says so, with its Undo (#90). No question
// first: a popover that asked took the editor's keys meanwhile (Cmd+Z undid the step behind it).
function remove(view: { id: string; name: string }) {
  emit('remove', view.id)
}

// More tabs than the room beside the title (a box with several views on a tablet, #59): the strip
// scrolls sideways, a finger's swipe or the buttons at its ends, which show only then and say on
// which side there is more; that side fades out. The open tab is always all in sight.
const strip = ref<HTMLElement>()
const more = ref({ before: false, after: false })
const overflows = ref(false)
function measure() {
  const el = strip.value
  if (!el) return
  overflows.value = el.scrollWidth > el.clientWidth + 1
  more.value = { before: el.scrollLeft > 1, after: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 }
}
const glide = (): ScrollBehavior => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
/** How far in from the strip's edge a tab is brought: clear of the fade there. */
const INSET = 24
/** Moves the strip by this many px, within its ends. */
function scrollStrip(el: HTMLElement, by: number, behavior: ScrollBehavior) {
  if (Math.abs(by) <= 0.5) return
  const left = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + by))
  // A page without a layout (the unit tests' jsdom) has no scrollTo.
  if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior })
  else el.scrollLeft = left
}
/**
 * A press on an end: a strip's width further, the tab cut at that end whole at the other one
 * (alone wider than the strip, at this one). A strip as narrow as a tablet's beside a lesson
 * never jumps over a tab.
 */
function page(side: -1 | 1) {
  const el = strip.value
  if (!el) return
  const room = el.getBoundingClientRect()
  const tabs = [...el.children].map((tab) => tab.getBoundingClientRect())
  const cut = side < 0 ? tabs.filter((tab) => tab.left < room.left - 0.5).at(-1) : tabs.find((tab) => tab.right > room.right + 0.5)
  if (!cut) return
  const wide = cut.width > room.width - 2 * INSET
  const by = side < 0 ? (wide ? cut.left - room.left - INSET : cut.right - room.right + INSET) : wide ? cut.right - room.right + INSET : cut.left - room.left - INSET
  scrollStrip(el, by, glide())
}
/** The open tab all in sight, clear of the fades: the strip goes no further than it must. */
function showCurrent() {
  const el = strip.value
  const tab = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.parentElement
  if (!el || !tab) return measure()
  const [box, room] = [tab.getBoundingClientRect(), el.getBoundingClientRect()]
  if (box.left < room.left + INSET) scrollStrip(el, box.left - room.left - INSET, 'auto')
  else if (box.right > room.right - INSET) scrollStrip(el, box.right - room.right + INSET, 'auto')
  measure()
}
useEventListener(strip, 'scroll', measure, { passive: true })
useResizeObserver(strip, () => showCurrent())
onMounted(showCurrent)
watch(
  [() => props.current, () => props.views.length],
  async () => {
    await nextTick()
    showCurrent()
  },
)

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
  <div class="flex max-w-full min-w-0 items-center gap-1" data-tour="views">
    <!-- Nothing here changes its width with the view that is open: every added tab has its own
         delete button, so going from tab to tab moves no tab and no button. It shows on the open
         tab, a pointed-at one and where nothing hovers; elsewhere it keeps its room unseen. -->
    <div class="bg-muted/70 flex min-w-0 items-center rounded-lg p-0.5">
      <button
        v-if="overflows"
        type="button"
        class="view-strip-end text-muted-foreground hover:text-foreground hover:bg-background/70 grid h-7 w-6 shrink-0 place-items-center rounded-md pointer-coarse:w-8"
        :class="{ invisible: !more.before }"
        aria-label="Earlier views"
        title="Earlier views"
        @click="page(-1)"
      >
        <ChevronLeftIcon class="size-4" aria-hidden="true" />
      </button>
      <div
        ref="strip"
        role="tablist"
        aria-label="Views"
        class="view-strip flex min-w-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain"
        :class="{ 'is-more-before': more.before, 'is-more-after': more.after }"
      >
        <div
          v-for="view in views"
          :key="view.id"
          role="presentation"
          class="group/tab flex h-7 shrink-0 items-center rounded-md transition-colors"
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
              class="rounded-md text-sm leading-7 font-medium whitespace-nowrap"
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
              class="hover:bg-muted hover:text-destructive text-muted-foreground mr-0.5 grid size-6 place-items-center rounded transition-opacity focus-visible:opacity-100 group-hover/tab:opacity-100 pointer-coarse:hidden"
              :class="view.id === current ? 'opacity-100' : 'opacity-0'"
              :aria-label="`Delete the view ${view.name}`"
              title="Delete this view (undo brings it back)"
              @click="remove(view)"
            >
              <Trash2Icon class="size-3.5" aria-hidden="true" />
            </button>
            <!-- A finger has no hover to show the bin and taps it by mistake: there it is in the tab's menu (#90), in the bin's place. -->
            <Popover v-if="changeable(view.id)">
              <PopoverTrigger as-child>
                <button
                  type="button"
                  class="hover:bg-muted text-muted-foreground mr-0.5 hidden size-6 place-items-center rounded pointer-coarse:grid"
                  :aria-label="`Actions of the view ${view.name}`"
                  title="Actions of this view"
                >
                  <EllipsisVerticalIcon class="size-3.5" aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" class="w-auto p-1">
                <Button variant="ghost" size="sm" class="text-destructive hover:text-destructive" :aria-label="`Delete the view ${view.name}`" @click="remove(view)">
                  <Trash2Icon aria-hidden="true" />
                  Delete this view
                </Button>
              </PopoverContent>
            </Popover>
          </template>
        </div>
      </div>
      <button
        v-if="overflows"
        type="button"
        class="view-strip-end text-muted-foreground hover:text-foreground hover:bg-background/70 grid h-7 w-6 shrink-0 place-items-center rounded-md pointer-coarse:w-8"
        :class="{ invisible: !more.after }"
        aria-label="More views"
        title="More views"
        @click="page(1)"
      >
        <ChevronRightIcon class="size-4" aria-hidden="true" />
      </button>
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
  </div>
</template>

<style scoped>
/* A strip wider than its room: no bar of its own (the buttons at its ends and a swipe move it),
   and it fades out on the side where there is more. */
.view-strip {
  scrollbar-width: none;
  --fade: 24px;
}
.view-strip::-webkit-scrollbar {
  display: none;
}
.view-strip.is-more-before {
  mask-image: linear-gradient(to right, transparent, #000 var(--fade));
}
.view-strip.is-more-after {
  mask-image: linear-gradient(to right, #000 calc(100% - var(--fade)), transparent);
}
.view-strip.is-more-before.is-more-after {
  mask-image: linear-gradient(to right, transparent, #000 var(--fade), #000 calc(100% - var(--fade)), transparent);
}
</style>
