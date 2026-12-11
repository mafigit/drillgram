<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { browserOnly } from '../lib/api'
import { focusShown } from '../lib/focus'
import { agentSharingAvailable } from '../lib/agentSharing'
import { roomBelow } from '../spotlight/place'
import { useSpotlight } from '../composables/useSpotlight'
import { markTourSeen, tourSeen } from '../tour/seen'
import { tourSteps } from '../tour/steps'
import { useNarrow, useTouch } from '../composables/useTouch'
import type { TourPlace, TourScene } from '../tour/steps'

// The tour (J63): a card that goes from one part of the editor to the next and says what it
// is for, with a light on that part. The page under it stays the app: a step that asks for
// something is done on the real thing, and the tour goes on when it was.
const props = defineProps<{
  /** Where the editor is and what was done in it. */
  scene: TourScene
  /** Nothing was ever done in the open workspace: there the tour starts by itself, once in a browser. */
  fresh: boolean
  /** Fills the empty workspace with the example the tour is told on. */
  load: () => void
  /** Opens the diagram a step is about. */
  go: (where: TourPlace) => Promise<unknown>
  /** Opens the history for the step about it; closes it behind that step, with the diagram back at now. */
  history: (open: boolean) => void
  /** Brings cards of the example near, by their names, clear of the bottom of the screen the card of the tour takes. */
  near?: (names: string[], room: number) => unknown
  /** Shows the whole diagram that is open. */
  whole?: () => unknown
  /** Opens the catalogue of tutorials: offered on the last card. */
  learn?: () => unknown
  /** Selects a card of the example by its name. */
  select?: (name: string) => unknown
}>()

const touch = useTouch()
/** A phone: the whole diagram is shown small, too small to work on a card of it. */
const narrow = useNarrow()

const steps = tourSteps(browserOnly, agentSharingAvailable)
/** The steps between the welcome and the goodbye: those are counted. */
const COUNTED = steps.length - 2

/** The step that is shown; none while there is no tour. */
const index = ref<number>()
const step = computed(() => (index.value === undefined ? undefined : steps[index.value]))
/** The editor as it was when the step began: what was done since is the step's. */
let before: TourScene = props.scene
/** On the way to a step's diagram: what happens meanwhile is no answer to the step before. */
let moving = false

async function show(to: number) {
  const next = steps[to]
  if (moving || !next) return
  moving = true
  try {
    if ((next.history ?? false) !== (step.value?.history ?? false)) props.history(next.history ?? false)
    if (next.at && props.scene.at !== next.at) await props.go(next.at)
    if (next.whole) await props.whole?.()
    // The card of the tour stands out of the way under the cards brought near. Its height is
    // that of the step before, at least that of a long step.
    if (narrow.value && next.near) await props.near?.(next.near, roomBelow(Math.max(cardSize.value.height, 260)))
    if (next.select) await props.select?.(next.select)
    // The editor says where it is, and what was just done in it, on its next turn.
    await nextTick()
  } finally {
    moving = false
  }
  before = props.scene
  index.value = to
}

/** Shows the welcome. The tour itself begins with its first button. */
function start() {
  index.value = 0
}
defineExpose({ start })

function end() {
  markTourSeen()
  index.value = undefined
}

function forward() {
  if (index.value === undefined) return
  if (index.value === 0) {
    // Said yes to: from here on the tour does not start by itself again.
    markTourSeen()
    if (props.scene.objects === 0) props.load()
  }
  if (index.value === steps.length - 1) end()
  else void show(index.value + 1)
}

const back = () => index.value !== undefined && void show(index.value - 1)

// What a step asks for was done: on to the next one. A label that is still being typed is
// part of what was asked for.
watch(
  () => [index.value, props.scene] as const,
  () => {
    const now = step.value
    if (moving || index.value === undefined || !now?.done || props.scene.typing) return
    if (now.done(props.scene, before)) void show(index.value + 1)
  },
)

// A reload in the middle of the tour: it goes on at the step it was at. That belongs to the tab.
const STEP_KEY = 'drillgram.tour.step'
watch(index, (now) => {
  try {
    if (now === undefined || now === 0) window.sessionStorage.removeItem(STEP_KEY)
    else window.sessionStorage.setItem(STEP_KEY, String(now))
  } catch {
    // Storage refused (a private window): a reload ends the tour.
  }
})
function keptStep(): number | undefined {
  try {
    const kept = Number(window.sessionStorage.getItem(STEP_KEY))
    return Number.isInteger(kept) && kept > 0 && kept < steps.length ? kept : undefined
  } catch {
    return undefined
  }
}

onMounted(() => {
  const kept = keptStep()
  if (kept === undefined) {
    if (props.fresh && !tourSeen()) start()
    return
  }
  // The example comes back with the workspace: the step waits for it.
  let resumed = false
  watch(
    () => props.scene.objects > 0,
    (loaded) => {
      if (!loaded || resumed) return
      resumed = true
      void show(kept)
    },
    { immediate: true },
  )
})

// Where the light and the card are (useSpotlight): the light on what the step points at, the
// card beside it.
const { card, cardSize, light, place } = useSpotlight({ target: () => step.value?.target, orElse: () => step.value?.orElse, side: () => step.value?.side, active: () => step.value !== undefined })
const text = computed(() => (step.value && touch.value ? (step.value.touch ?? step.value.text) : step.value?.text))

// The welcome and the goodbye stand over a page that waits: a modal dialog. The keyboard is with
// their button and stays in the card, the app behind it is inert, and Escape ends the tour.
const primary = ref<InstanceType<typeof Button>>()
const modal = computed(() => step.value !== undefined && !step.value.target)
const app = () => document.getElementById('app')
watch(modal, (now) => app()?.toggleAttribute('inert', now), { immediate: true })
// The card is hidden until it was measured, and a hidden button takes no focus: it is given
// once the card shows, and again for the goodbye (focusShown: WebKit may refuse it at first).
const shownModal = computed(() => (modal.value && cardSize.value.width > 0 ? step.value?.id : undefined))
watch(
  shownModal,
  (shown) => {
    const button = primary.value?.$el as HTMLElement | undefined
    if (shown && button) focusShown(button, () => shownModal.value === shown)
  },
  { flush: 'post' },
)
onBeforeUnmount(() => app()?.removeAttribute('inert'))

function keepFocus(event: KeyboardEvent) {
  if (!modal.value || !card.value) return
  const controls = [...card.value.querySelectorAll<HTMLElement>('button:not([disabled])')]
  const [first, last] = [controls[0], controls.at(-1)]
  if (!first || !last) return
  const at = controls.indexOf(document.activeElement as HTMLElement)
  if (event.shiftKey ? at <= 0 : at === controls.length - 1 || at === -1) {
    event.preventDefault()
    ;(event.shiftKey ? last : first).focus()
  }
}
</script>

<template>
  <Teleport to="body">
    <template v-if="step && index !== undefined">
      <!-- The welcome and the goodbye point at nothing: the page waits behind them. -->
      <div v-if="!step.target" class="fixed inset-0 z-40 bg-black/10 supports-backdrop-filter:backdrop-blur-xs" />
      <!-- The light: a frame around what the step is about, the rest a little darker. It takes
           no click: what it shows is used as ever. -->
      <div v-else-if="light" data-testid="tour-spotlight" class="tour-light pointer-events-none fixed z-40 rounded-xl" :style="light" />
      <section
        ref="card"
        role="dialog"
        aria-label="Tour"
        :aria-modal="modal ? 'true' : undefined"
        class="tour-card bg-popover text-popover-foreground fixed z-40 flex w-88 max-w-[calc(100vw-1.5rem)] flex-col gap-2.5 rounded-2xl border p-4 text-sm shadow-xl"
        :style="place"
        @keydown.esc.stop="end"
        @keydown.tab="keepFocus"
      >
        <img v-if="index === 0" src="/logo.svg" alt="" class="size-9 rounded-lg" />
        <div class="flex items-start justify-between gap-3">
          <div class="flex min-w-0 flex-col gap-0.5">
            <p v-if="index > 0 && index <= COUNTED" class="text-muted-foreground text-xs font-medium">Step {{ index }} of {{ COUNTED }}</p>
            <h3 class="text-base leading-tight font-semibold tracking-tight">{{ step.title }}</h3>
          </div>
          <Button
            v-if="index > 0 && index < steps.length - 1"
            variant="ghost"
            size="icon-xs"
            class="text-muted-foreground -mt-1 -mr-1 shrink-0"
            aria-label="End the tour"
            title="End the tour"
            @click="end"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
        <div aria-live="polite" class="flex flex-col gap-1.5">
          <p class="leading-snug">{{ text }}</p>
          <p v-if="step.done" class="text-muted-foreground text-xs leading-snug">Try it, or press "Next".</p>
        </div>
        <!-- How far the tour is: a line that fills. -->
        <div v-if="index > 0 && index <= COUNTED" class="bg-muted h-1 overflow-hidden rounded-full" aria-hidden="true">
          <div class="tour-progress bg-primary h-full rounded-full" :style="{ width: `${(index / COUNTED) * 100}%` }" />
        </div>
        <div class="flex items-center justify-end gap-2 pt-0.5">
          <!-- The tour ends where a course can begin (Tutorial 2/11). -->
          <Button v-if="index === steps.length - 1 && learn" variant="ghost" class="mr-auto" @click="end(), learn()">Learn</Button>
          <Button v-if="index === 0" variant="ghost" @click="end">Skip the tour</Button>
          <Button v-else-if="index > 1" variant="ghost" @click="back">Back</Button>
          <Button ref="primary" @click="forward">
            {{ index === 0 ? 'Start the tour' : index === steps.length - 1 ? 'Done' : 'Next' }}
          </Button>
        </div>
      </section>
    </template>
  </Teleport>
</template>

<style scoped>
/* The frame, and around it the dark that makes the rest of the page step back. */
.tour-light {
  box-shadow:
    0 0 0 2px var(--primary),
    0 0 0 200vmax rgb(0 0 0 / 0.22);
}

.tour-progress {
  transition: width 200ms ease;
}

@media (prefers-reduced-motion: reduce) {
  .tour-progress {
    transition: none;
  }
}
</style>
