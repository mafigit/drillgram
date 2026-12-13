<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { failureText } from '../lib/api'
import { focusShown } from '../lib/focus'
import { showError } from '../composables/useErrors'
import { roomBelow } from '../spotlight/place'
import { useSpotlight } from '../composables/useSpotlight'
import { markTourSeen, tourSeen } from '../tour/seen'
import { forgetRun, keepRun, keptRun } from '../tour/run'
import type { TourRun } from '../tour/run'
import { TOUR_STEPS } from '../tour/steps'
import { useNarrow, useTouch } from '../composables/useTouch'
import type { TourPlace, TourScene } from '../tour/steps'

// The tour (J63): a card that goes from one part of the editor to the next and says what it
// is for, with a light on that part. The page under it stays the app: a step that asks for
// something is done on the real thing, and the tour goes on when it was. It is told in a
// workspace of its own, made from the example (#92): the user's own stays as it was, and the
// end leads back to it.
const props = defineProps<{
  /** Where the editor is and what was done in it. */
  scene: TourScene
  /** Nothing was ever done in the open workspace: there the tour starts by itself, once in a browser. */
  fresh: boolean
  /** The workspace that is open, by its id. */
  workspace: string
  /** Fills the empty workspace with the example the tour is told on. */
  load: () => void
  /** Makes the workspace the tour is told in, empty; its id. */
  make: () => Promise<string>
  /** Opens a workspace; whether it was opened (a question on the way may keep the user where they are). */
  open: (workspace: string) => Promise<boolean>
  /** Takes the example's workspace away. */
  drop: (workspace: string) => Promise<unknown>
  /** Opens the diagram a step is about. */
  go: (where: TourPlace) => Promise<unknown>
  /** Brings cards of the example near, by their names, clear of the bottom of the screen the card of the tour takes. */
  near?: (names: string[], room: number, most?: number) => unknown
  /** Opens the catalogue of tutorials: offered on the last card. */
  learn?: () => unknown
  /** Selects a card of the example by its name. */
  select?: (name: string) => unknown
}>()

const touch = useTouch()
/** A phone: the whole diagram is shown small, too small to work on a card of it. */
const narrow = useNarrow()

const steps = TOUR_STEPS
/** The steps between the welcome and the goodbye: those are counted. */
const COUNTED = steps.length - 2
const LAST = steps.length - 1

/** The step that is shown; none while there is no tour. */
const index = ref<number>()
const step = computed(() => (index.value === undefined ? undefined : steps[index.value]))
/** The editor as it was when the step began: what was done since is the step's. */
let before: TourScene = props.scene
/** On the way to a step's diagram: what happens meanwhile is no answer to the step before. */
let moving = false
/** The tour under way: where it began, and the example's workspace it is told in. */
let run: TourRun | undefined
/** Going from one workspace to the other, at the start and at the end: its button is busy. */
const busy = ref(false)

async function show(to: number) {
  const next = steps[to]
  if (moving || !next) return
  moving = true
  try {
    if (next.at && props.scene.at !== next.at) await props.go(next.at)
    // The card of the tour stands out of the way under the cards brought near. On a phone its
    // height is that of the step before, at least that of a long step; elsewhere it stands in a
    // corner, beside them.
    if (next.near && (narrow.value || next.near.everywhere)) await props.near?.(next.near.cards, roomBelow(narrow.value ? Math.max(cardSize.value.height, 260) : 0))
    // On a wider screen the first step shows the box and what is around it, not the whole
    // landscape of the example (J157): its 22 cards and 30 lines were the first picture the tour gave.
    else if (next.near?.wide && !narrow.value) await props.near?.(next.near.wide, roomBelow(0), next.near.most)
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
  forgetRun()
  run = undefined
  index.value = undefined
}

/** "Start the tour": the example's workspace is made and opened; the tour goes on there. */
async function begin() {
  // Said yes to: from here on the tour does not start by itself again.
  markTourSeen()
  busy.value = true
  try {
    const made = await props.make()
    keepRun({ step: 1, from: props.workspace, workspace: made })
    if (!(await props.open(made))) {
      forgetRun()
      await props.drop(made)
    }
  } catch (failure) {
    showError(`The tour could not make its workspace. ${failureText(failure)}`)
  } finally {
    busy.value = false
  }
}

/** "Start your own diagram": back to the workspace the tour began in, as it was; the example's goes. */
async function ownDiagram() {
  const { from, workspace } = run ?? {}
  if (!from || !workspace || from === workspace) return end()
  busy.value = true
  try {
    if (!(await props.open(from))) return
    markTourSeen()
    forgetRun()
    await props.drop(workspace)
  } catch (failure) {
    showError(`The example's workspace could not be taken away. ${failureText(failure)}`)
  } finally {
    busy.value = false
  }
}

function forward() {
  if (index.value === undefined || busy.value) return
  if (index.value === 0) void begin()
  else if (index.value === LAST) void ownDiagram()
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

// A reload in the middle of the tour, or the workspace of the example just opened: it goes on at
// the step it was at. That belongs to the tab.
watch(index, (now) => {
  if (run && now !== undefined && now > 0) keepRun((run = { ...run, step: now }))
})

onMounted(() => {
  const kept = keptRun()
  // Only in the example's workspace: elsewhere the tour waits until the user is back there.
  if (!kept || kept.workspace !== props.workspace) {
    if (props.fresh && !tourSeen()) start()
    return
  }
  run = kept
  // The example comes back with the workspace, or is loaded into it, new: the step waits for it.
  if (props.scene.objects === 0) props.load()
  let resumed = false
  watch(
    () => props.scene.objects > 0,
    (loaded) => {
      if (!loaded || resumed) return
      resumed = true
      void show(kept.step)
    },
    { immediate: true },
  )
})

// The handle of the card a step asks to connect from is shown big enough to take (#92, main.css).
watch(
  () => step.value?.handle === true,
  (shown) => document.documentElement.classList.toggle('tour-handle', shown),
  { immediate: true },
)
onBeforeUnmount(() => document.documentElement.classList.remove('tour-handle'))

// Where the light and the card are (useSpotlight): the light on what the step points at, the
// card beside it.
const { card, cardSize, light, place } = useSpotlight({ target: () => step.value?.target, side: () => step.value?.side, active: () => step.value !== undefined })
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
            v-if="index > 0 && index < LAST"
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
        <!-- The end (#92): the user's own diagram first, the example kept, or a course begun (Tutorial 2/11). -->
        <div v-if="index === LAST" class="flex flex-col gap-2 pt-0.5">
          <Button ref="primary" class="w-full" :disabled="busy" :aria-busy="busy" @click="forward">
            <LoaderCircleIcon v-if="busy" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            Start your own diagram
          </Button>
          <div class="flex items-center gap-2">
            <Button v-if="learn" variant="ghost" :disabled="busy" @click="end(), learn()">Take a course</Button>
            <Button variant="outline" class="ml-auto" :disabled="busy" @click="end">Keep the example</Button>
          </div>
        </div>
        <div v-else class="flex items-center justify-end gap-2 pt-0.5">
          <Button v-if="index === 0" variant="ghost" :disabled="busy" @click="end">Skip the tour</Button>
          <Button v-else-if="index > 1" variant="ghost" @click="back">Back</Button>
          <Button ref="primary" :disabled="busy" :aria-busy="busy" @click="forward">
            <LoaderCircleIcon v-if="busy" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {{ index === 0 ? 'Start the tour' : 'Next' }}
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
