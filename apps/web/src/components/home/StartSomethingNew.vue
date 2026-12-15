<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { LayoutGridIcon, LoaderCircleIcon, PlusIcon } from '@lucide/vue'
import { EXAMPLES } from '@drillgram/model'
import type { Example } from '@drillgram/model'
import { makeBlank, making } from '../../composables/useBlankWorkspace'
import { showError } from '../../composables/useErrors'
import { starting } from '../../composables/useLesson'
import { withLog } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import { previewOfWorkspace } from '../../lib/previews'
import type { Preview } from '../../lib/previews'
import DiagramPreview from './DiagramPreview.vue'

// "Start something new" on Home (J132): a blank workspace or an example of the catalogue (J90),
// each in a workspace of its own, open in the editor at once. All in sight, two by two on a phone
// (J160, J163): an example shows its diagram and says what it is. The courses have a section of
// their own (J159). The tiles are one stop of the keyboard, the arrows go between them, by rows
// too (J160, J164). Folded, once the user has work of their own (J164): Blank, the first examples
// and "All examples", one row under Recent.
const props = defineProps<{ folded?: boolean }>()
const router = useRouter()
const busy = () => making.value !== undefined || starting.value !== undefined

/** A blank workspace asks for nothing first (J161): "Untitled", renamed when the user likes. */
function blank() {
  if (!busy()) void makeBlank(router)
}

/** Folded, this many examples beside Blank; "All examples" unfolds the rest for the visit. */
const FOLDED = 3
const unfolded = ref(false)
const shown = computed(() => (props.folded && !unfolded.value ? EXAMPLES.slice(0, FOLDED) : EXAMPLES))
const more = computed(() => shown.value.length < EXAMPLES.length)
function unfold() {
  unfolded.value = true
  // The keyboard stays where it was: on the first example it had not shown.
  void nextTick(() => {
    current.value = FOLDED + 1
    grid.value?.querySelectorAll<HTMLButtonElement>('[data-tile]')[current.value]?.focus()
  })
}

async function fromExample(example: Example) {
  if (busy()) return
  making.value = example.id
  try {
    // Made from it: where the workspace starts, which undo does not take back (J175).
    const event = { type: 'exampleLoaded' as const, example: example.id, edition: example.edition, start: true as const }
    const made = await withLog(example.name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
    await router.push(`/w/${made.id}`)
  } catch (failure) {
    showError(`"${example.name}" could not be made. ${failureText(failure)}`)
  } finally {
    making.value = undefined
  }
}

/** The examples' pictures: built once the page is drawn, some milliseconds, and kept for the visit. */
let built: Record<string, Preview | undefined> | undefined
const previews = shallowRef<Record<string, Preview | undefined>>(built ?? {})
onMounted(() => {
  if (built) return
  requestAnimationFrame(() => {
    built ??= Object.fromEntries(EXAMPLES.map((example) => [example.id, previewOfWorkspace(example.build(example.edition))]))
    previews.value = built
  })
})

/** The tile the keyboard comes to: Tab stops at one, the arrows move between them, up and down by a row. */
const tiles = computed(() => 1 + shown.value.length + (more.value ? 1 : 0))
const current = ref(0)
const grid = ref<HTMLElement>()
/** The tiles in a row of the grid, as the page lays it out now. */
const columns = () => (grid.value ? getComputedStyle(grid.value).gridTemplateColumns.split(' ').filter(Boolean).length : 1)
function move(event: KeyboardEvent) {
  const row = columns()
  const by = { ArrowRight: 1, ArrowDown: row, ArrowLeft: -1, ArrowUp: -row }[event.key]
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? tiles.value - 1 : by === undefined ? undefined : current.value + by
  if (to === undefined) return
  event.preventDefault()
  current.value = Math.max(0, Math.min(tiles.value - 1, to))
  grid.value?.querySelectorAll<HTMLButtonElement>('[data-tile]')[current.value]?.focus()
}

const tile =
  'bg-card hover:border-foreground/25 focus-visible:ring-ring/50 flex min-w-0 flex-col items-start overflow-hidden rounded-xl border text-left outline-none transition-colors focus-visible:ring-3 disabled:opacity-60'
/** The canvas's dotted ground, as the editor's and Browse's grid have it. */
const ground = { backgroundColor: 'var(--canvas)', backgroundImage: 'radial-gradient(var(--canvas-dot) 1px, transparent 1px)', backgroundSize: '12px 12px' }
</script>

<template>
  <section aria-labelledby="start-new" class="flex flex-col gap-2.5">
    <h3 id="start-new" class="text-sm font-semibold">Start something new</h3>
    <div
      ref="grid"
      class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]"
      :aria-busy="busy()"
      @keydown="move"
    >
      <button type="button" data-tile :class="tile" :tabindex="current === 0 ? 0 : -1" :disabled="busy()" :aria-busy="making === 'blank'" @focus="current = 0" @click="blank">
        <span class="grid h-16 w-full place-items-center border-b max-sm:h-12" :style="ground" aria-hidden="true">
          <!-- Outlined, not a fill of ink: the page has one main button, not three (J164). -->
          <span class="bg-card border-foreground/30 text-foreground grid size-8 place-items-center rounded-lg border">
            <LoaderCircleIcon v-if="making === 'blank'" class="size-4 animate-spin" />
            <PlusIcon v-else class="size-4" />
          </span>
        </span>
        <span class="flex flex-col gap-0.5 p-3">
          <span class="text-sm font-medium">Blank workspace</span>
          <span class="text-muted-foreground text-xs">Empty, to draw from scratch</span>
        </span>
      </button>
      <button
        v-for="(example, at) in shown"
        :key="example.id"
        type="button"
        data-tile
        :class="tile"
        :tabindex="current === at + 1 ? 0 : -1"
        :disabled="busy()"
        :aria-busy="making === example.id"
        @focus="current = at + 1"
        @click="fromExample(example)"
      >
        <span class="relative grid h-16 w-full place-items-center border-b px-3 py-2 max-sm:h-12" :style="ground">
          <LoaderCircleIcon v-if="making === example.id" class="text-muted-foreground absolute top-2 right-2 size-4 animate-spin" aria-hidden="true" />
          <DiagramPreview v-if="previews[example.id]" :preview="previews[example.id]!" :label="`${example.name}: its Overview`" />
        </span>
        <span class="flex min-w-0 flex-col gap-0.5 p-3">
          <span class="text-sm font-medium">{{ example.name }}</span>
          <span data-about class="text-muted-foreground line-clamp-2 text-xs text-pretty max-sm:hidden" :title="example.about">{{ example.brief }}</span>
          <span class="text-muted-foreground text-xs">Example · {{ example.group }}</span>
        </span>
      </button>
      <button
        v-if="more"
        type="button"
        data-tile
        :class="tile"
        :tabindex="current === tiles - 1 ? 0 : -1"
        :disabled="busy()"
        @focus="current = tiles - 1"
        @click="unfold"
      >
        <span class="grid h-16 w-full place-items-center border-b max-sm:h-12" :style="ground" aria-hidden="true">
          <LayoutGridIcon class="text-muted-foreground size-5" />
        </span>
        <span class="flex flex-col gap-0.5 p-3">
          <span class="text-sm font-medium">All examples</span>
          <span class="text-muted-foreground text-xs tabular-nums">{{ EXAMPLES.length }} examples</span>
        </span>
      </button>
    </div>
  </section>
</template>
