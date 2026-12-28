<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDownIcon, ShapesIcon } from '@lucide/vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import type { BoxShape, ElementKind, PseudostateKind, SysmlMetaclass, UmlMetaclass, ViewNotation } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { iconUrl, useTechIcons } from '../composables/useTechIcons'
import { Input } from '@/components/ui/input'
import { KIND_ICON, searchShapes } from './canvas/kinds'
import type { FoundShape } from './canvas/kinds'
import { rememberShape } from './canvas/recentShapes'
import { RECENT_TABS, SHAPE_WORDS, addsShape, shapeLibraries, shapeTabs } from '../session/shapeMenus'
import ShapeGlyph from './canvas/ShapeGlyph.vue'
import { useTouch } from '../composables/useTouch'
import { startToolDrag } from '../composables/useToolDrag'

// "Add shape": the shapes of every library, one tab per library, and a search over all of them.
// Every shape goes on every diagram: a box of any kind may stand anywhere, in any other box; no
// kind says what lives in what. Which libraries, in which order, with a tab or not, and the
// words are session/shapeMenus.ts's, which the core has too, for the native apps.
const props = defineProps<{
  /** The notation of the open view (J89): it opens on that notation's library. */
  notation?: ViewNotation
  /** Asked to open from elsewhere (N or /, the empty workspace); `byKey`: from the keyboard. A new object each time. */
  ask?: { byKey: boolean }
  /** Why it adds nothing now (J149, viewing the past): disabled, with this as its title. */
  disabled?: string
}>()
const emit = defineEmits<{ pick: [kind: ElementKind, technology?: string, shape?: BoxShape, icon?: string, uml?: UmlMetaclass, pseudostate?: PseudostateKind, sysml?: SysmlMetaclass, pin?: 'in' | 'out'] }>()

const open = ref(false)
// The clouds' libraries (J76) are made from the icon library, which is large: it loads when the
// picker is first opened, and the libraries are there as soon as it has.
const opened = ref(false)
const cloudIcons = computed(() => (opened.value ? useTechIcons().value : new Map()))
watch(open, (now) => {
  if (now) opened.value = true
})
// With a finger the search waits for a tap: a keyboard that came by itself would cover the shapes.
const touch = useTouch()
/** Opened by a key (N or /): a keyboard is at hand, the search takes what is typed. */
const keyed = ref(false)
watch(open, (now) => now || (keyed.value = false))
watch(
  () => props.ask,
  (asked) => {
    if (!asked) return
    keyed.value = asked.byKey
    open.value = true
  },
)
const libraries = computed(() => shapeLibraries(cloudIcons.value.values()))
/** The tab shown first: the library last picked from, kept in the browser. */
const TAB_KEY = 'drillgram.shapeLibrary'
function storedTab(): string | undefined {
  try {
    return window.localStorage.getItem(TAB_KEY) ?? undefined
  } catch {
    return undefined
  }
}
const chosen = ref(storedTab())
/** The libraries picked from last, the latest first: they stay on the tabs. */
const RECENT_KEY = 'drillgram.shapeLibraries'
function storedRecent(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}
const recent = ref(storedRecent())
/** The libraries picked since the picker opened. */
const pickedHere = ref<string[]>([])
watch(open, (now) => now && (pickedHere.value = []))
const tabs = computed(() => shapeTabs(libraries.value, props.notation, { last: chosen.value, recent: recent.value, here: pickedHere.value }))
const tab = computed({
  get: () => tabs.value.first,
  set: (name: string) => {
    pickedHere.value = [...pickedHere.value, name]
    chosen.value = name
    recent.value = [name, ...recent.value.filter((other) => other !== name)].slice(0, RECENT_TABS)
    try {
      window.localStorage.setItem(TAB_KEY, name)
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value))
    } catch {
      // Private windows may refuse: the first tab is then shown next time.
    }
  },
})
// Seventeen libraries made six rows of tabs: on them Basic and C4, the view's notation's, the one
// open and the three picked from last; the others under "More libraries".
const allLibraries = ref(false)
watch(open, (now) => now && (allLibraries.value = false))
const shownLibraries = computed(() => (allLibraries.value ? libraries.value : libraries.value.filter((library) => tabs.value.tabs.includes(library.name))))
// Shown while it has libraries to show, and while they are shown, to take them away again.
const moreLibraries = computed(() => allLibraries.value || shownLibraries.value.length < libraries.value.length)

// Searching: with something typed, the tabs give way to what was found, in every library.
const query = ref('')
const found = computed(() => searchShapes(libraries.value, query.value))
const searching = computed(() => query.value.trim() !== '')

function pick(shape: FoundShape) {
  open.value = false
  query.value = ''
  rememberShape(shape)
  emit('pick', shape.kind, shape.technology, shape.shape, shape.icon, shape.uml, shape.pseudostate, shape.sysml, shape.pin)
}

/** Enter in the search takes the first shape found. */
function pickFirst() {
  if (found.value[0]) pick(found.value[0])
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <!-- Dragged onto the canvas instead, it puts a plain box where it is let go. On a phone its
           sign alone: the toolbar keeps room for a selection's buttons there too (#71). -->
      <Button variant="ghost" size="lg" :disabled="disabled !== undefined" :title="disabled ?? 'Add a shape, or drag a box where it goes'" @pointerdown="(event: PointerEvent) => disabled === undefined && startToolDrag('box', event)">
        <ShapesIcon aria-hidden="true" />
        <span class="max-sm:sr-only">Add shape</span>
        <span class="tool-word" aria-hidden="true">Shape</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" class="w-80 p-0" :aria-label="SHAPE_WORDS.title" @open-auto-focus="(event: Event) => touch && !keyed && event.preventDefault()">
      <div class="border-b p-1.5">
        <Input v-model="query" type="search" :aria-label="SHAPE_WORDS.search" :placeholder="SHAPE_WORDS.search" class="h-8" @keydown.enter.prevent="pickFirst" />
      </div>
      <div v-if="searching" role="list" aria-label="Shapes found" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto p-1.5">
        <p v-if="found.length === 0" role="status" class="text-muted-foreground px-2 py-3 text-center text-sm">{{ SHAPE_WORDS.none }}</p>
        <button
          v-for="shape in found"
          :key="`${shape.library} ${shape.icon ?? shape.label}`"
          type="button"
          role="listitem"
          :aria-label="addsShape(shape)"
          class="hover:bg-accent focus-visible:bg-accent flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none"
          @click="pick(shape)"
        >
          <span class="kind-chip grid size-7 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${shape.kind})` }">
            <img v-if="shape.icon" :src="iconUrl(shape.icon)" alt="" loading="lazy" class="size-5 rounded-sm bg-white object-contain p-px" />
            <ShapeGlyph v-else-if="shape.shape" :shape="shape.shape" />
            <component :is="KIND_ICON[shape.kind]" v-else class="size-4" aria-hidden="true" />
          </span>
          <span class="flex min-w-0 flex-col">
            <span class="text-sm font-medium">{{ shape.label }}</span>
            <span class="text-muted-foreground truncate text-xs">{{ shape.about }}</span>
          </span>
          <span class="text-muted-foreground ml-auto shrink-0 text-xs">{{ shape.library }}</span>
        </button>
      </div>
      <TabsRoot v-else v-model="tab" class="flex flex-col">
        <div class="flex flex-wrap items-center gap-1 border-b p-1.5">
          <TabsList aria-label="Shape libraries" class="flex flex-wrap gap-1">
            <TabsTrigger
              v-for="library in shownLibraries"
              :key="library.name"
              :value="library.name"
              class="data-[state=active]:bg-accent text-muted-foreground data-[state=active]:text-foreground rounded-md px-2.5 py-1 text-sm font-medium"
            >
              {{ library.name }}
            </TabsTrigger>
          </TabsList>
          <button
            v-if="moreLibraries"
            type="button"
            :aria-expanded="allLibraries"
            class="text-muted-foreground hover:text-foreground hover:bg-accent flex items-center gap-1 rounded-md px-2.5 py-1 text-sm font-medium"
            @click="allLibraries = !allLibraries"
          >
            {{ SHAPE_WORDS.more }}
            <ChevronDownIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': allLibraries }" aria-hidden="true" />
          </button>
        </div>
        <TabsContent v-for="library in libraries" :key="library.name" :value="library.name" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto p-1.5">
          <p class="text-muted-foreground px-2 pb-1 text-xs">{{ library.about }}</p>
          <button
            v-for="shape in library.shapes"
            :key="shape.icon ?? shape.label"
            type="button"
            :aria-label="addsShape(shape)"
            class="hover:bg-accent focus-visible:bg-accent flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none"
            @click="pick({ ...shape, library: library.name })"
          >
            <span class="kind-chip grid size-7 shrink-0 place-items-center rounded-md" :style="{ '--kind': `var(--kind-${shape.kind})` }">
              <!-- A shape with an icon of the library (a language's): shown as it is, on white. -->
              <img v-if="shape.icon" :src="iconUrl(shape.icon)" alt="" loading="lazy" class="size-5 rounded-sm bg-white object-contain p-px" />
              <ShapeGlyph v-else-if="shape.shape" :shape="shape.shape" />
              <component :is="KIND_ICON[shape.kind]" v-else class="size-4" aria-hidden="true" />
            </span>
            <span class="flex min-w-0 flex-col">
              <span class="text-sm font-medium">{{ shape.label }}</span>
              <span class="text-muted-foreground truncate text-xs">{{ shape.about }}</span>
            </span>
          </button>
        </TabsContent>
      </TabsRoot>
    </PopoverContent>
  </Popover>
</template>
