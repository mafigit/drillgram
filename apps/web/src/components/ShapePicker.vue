<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDownIcon, ShapesIcon } from '@lucide/vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import type { BoxShape, ElementKind, PseudostateKind, SysmlMetaclass, UmlMetaclass, ViewNotation } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { iconUrl, useTechIcons } from '../composables/useTechIcons'
import { Input } from '@/components/ui/input'
import { KIND_ICON, NOTATION_LIBRARY, SHAPE_LIBRARIES, iconLibraries, isModellingLibrary, searchShapes } from './canvas/kinds'
import type { FoundShape } from './canvas/kinds'
import { rememberShape } from './canvas/recentShapes'
import ShapeGlyph from './canvas/ShapeGlyph.vue'
import { useTouch } from '../composables/useTouch'
import { startToolDrag } from '../composables/useToolDrag'

// "Add shape": the shapes of every library, one tab per library, and a search over all of them.
// Every shape goes on every diagram.
const props = defineProps<{
  /** The shapes the open diagram can hold. */
  kinds: ElementKind[]
  /** The notation of the open view (J89): it opens on that notation's library. */
  notation?: ViewNotation
  /** Asked to open from elsewhere (N or /, the empty workspace); `byKey`: from the keyboard. A new object each time. */
  ask?: { byKey: boolean }
  /** Why it adds nothing now (J149, viewing the past): disabled, with this as its title. */
  disabled?: string
}>()
const emit = defineEmits<{ pick: [kind: ElementKind, technology?: string, shape?: BoxShape, icon?: string, uml?: UmlMetaclass, pseudostate?: PseudostateKind, sysml?: SysmlMetaclass, pin?: 'in' | 'out'] }>()

const open = ref(false)
/** The library of the view's notation, while no other tab was picked since the picker opened. */
const notationTab = ref<string>()
// The clouds' libraries (J76) are made from the icon library, which is large: it loads when the
// picker is first opened, and the libraries are there as soon as it has.
const opened = ref(false)
const cloudIcons = computed(() => (opened.value ? useTechIcons().value : new Map()))
watch(open, (now) => {
  if (now) opened.value = true
  // A view drawn in a notation opens on its library; another tab picked is taken from then on.
  if (now) notationTab.value = props.notation && NOTATION_LIBRARY[props.notation]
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
// UML's and SysML's libraries last, after the clouds': C4 and free drawing come first (J117, J140).
const libraries = computed(() =>
  [...SHAPE_LIBRARIES.filter((library) => !isModellingLibrary(library.name)), ...iconLibraries(cloudIcons.value.values()), ...SHAPE_LIBRARIES.filter((library) => isModellingLibrary(library.name))].map((library) => ({ ...library, shapes: library.shapes.filter((shape) => props.kinds.includes(shape.kind)) })).filter(
    (library) => library.shapes.length > 0,
  ),
)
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
// UML's and SysML's tabs not on a C4 view (J117, J140): there one picked last time is no tab of
// its own, nor the tab the picker opens on, unless picked under "More libraries" since the picker
// opened. Free drawing, in no notation, keeps the tabs picked last, as before.
const modellingView = computed(() => props.notation !== 'c4')
const pickedHere = ref(new Set<string>())
watch(open, (now) => now && (pickedHere.value = new Set()))
const inUse = (name: string | undefined) => name !== undefined && (!isModellingLibrary(name) || modellingView.value || pickedHere.value.has(name))
const tab = computed({
  get: () => libraries.value.find((library) => library.name === (notationTab.value ?? (inUse(chosen.value) ? chosen.value : undefined)))?.name ?? libraries.value[0]?.name ?? '',
  set: (name: string) => {
    pickedHere.value = new Set([...pickedHere.value, name])
    notationTab.value = undefined
    chosen.value = name
    recent.value = [name, ...recent.value.filter((other) => other !== name)].slice(0, 3)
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
const ALWAYS = ['Basic', 'C4']
const allLibraries = ref(false)
watch(open, (now) => now && (allLibraries.value = false))
const shownLibraries = computed(() => {
  if (allLibraries.value) return libraries.value
  const near = new Set([...ALWAYS, tab.value, ...recent.value.filter(inUse), ...(props.notation ? [NOTATION_LIBRARY[props.notation]] : [])])
  return libraries.value.filter((library) => near.has(library.name))
})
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

/**
 * What a shape found is called. One of a cloud's library (J76) says its library: the clouds
 * share names with each other and with ours (Azure's "Table" beside the Basic table).
 */
const foundName = (shape: FoundShape) => (shape.shape === 'icon' && shape.icon ? `Add ${shape.label} (${shape.library})` : `Add ${shape.label}`)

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
    <PopoverContent side="top" class="w-80 p-0" aria-label="Shapes" @open-auto-focus="(event: Event) => touch && !keyed && event.preventDefault()">
      <div class="border-b p-1.5">
        <Input v-model="query" type="search" aria-label="Search shapes" placeholder="Search shapes" class="h-8" @keydown.enter.prevent="pickFirst" />
      </div>
      <div v-if="searching" role="list" aria-label="Shapes found" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto p-1.5">
        <p v-if="found.length === 0" role="status" class="text-muted-foreground px-2 py-3 text-center text-sm">No shape found.</p>
        <button
          v-for="shape in found"
          :key="`${shape.library} ${shape.icon ?? shape.label}`"
          type="button"
          role="listitem"
          :aria-label="foundName(shape)"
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
            More libraries
            <ChevronDownIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': allLibraries }" aria-hidden="true" />
          </button>
        </div>
        <TabsContent v-for="library in libraries" :key="library.name" :value="library.name" class="flex max-h-80 flex-col gap-0.5 overflow-y-auto p-1.5">
          <p class="text-muted-foreground px-2 pb-1 text-xs">{{ library.about }}</p>
          <button
            v-for="shape in library.shapes"
            :key="shape.icon ?? shape.label"
            type="button"
            :aria-label="`Add ${shape.label}`"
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
